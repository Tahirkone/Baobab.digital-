-- Count self-service CV creations against the active subscription entitlement.
-- The service is the synchronized catalogue entry for public.services.id = 5.
create or replace function public.create_cyber_cv_order(
  p_service_id integer,
  p_template text,
  p_data jsonb
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_order_id uuid;
  v_draft_id uuid;
  v_price integer;
  v_quota_allowed boolean := false;
  v_quota_reason text;
begin
  if v_uid is null or not exists (
    select 1 from public.profiles p where p.id = v_uid and p.role = 'client'
  ) then
    raise exception 'Connexion client requise.';
  end if;
  if p_template not in ('classic','modern','student','minimal','elegant','creative','executive','compact','sidebar','academic') then
    raise exception 'Modèle de CV invalide.';
  end if;
  if jsonb_typeof(p_data) is distinct from 'object' or length(p_data::text) > 250000 then
    raise exception 'Le CV dépasse la taille autorisée. Réduisez le nombre ou la taille des images.';
  end if;
  if length(trim(coalesce(p_data->>'firstName',''))) < 1
    or length(trim(coalesce(p_data->>'lastName',''))) < 1
    or length(trim(coalesce(p_data->>'jobTitle',''))) < 2 then
    raise exception 'Renseignez au minimum le nom, le prénom et le poste recherché.';
  end if;
  if exists (
    select 1 from jsonb_each_text(p_data) e
    where e.key <> '_design' and length(e.value) > 12000
  ) then
    raise exception 'Un champ de texte du CV est trop long.';
  end if;

  select s.indicative_price_fcfa into v_price
  from public.services s
  where s.id = p_service_id
    and s.active = true
    and s.kind = 'prestation'
    and s.name ilike '%cv%'
    and s.pricing_type = 'fixed'
  for share;
  if not found then
    raise exception 'La prestation de création de CV à prix fixe est indisponible.';
  end if;
  if v_price is null or v_price < 0 then
    raise exception 'Le tarif de création du CV n’est pas correctement configuré. Contactez NEXO.';
  end if;

  -- A subscription quota covers this CV when the plan includes the CV service.
  -- Exhausted or absent entitlements fall back to the configurable unit price.
  select q.allowed, q.reason
    into v_quota_allowed, v_quota_reason
  from public.consume_cyber_service_quota('nexo_catalog_5', 1, null) q;

  v_order_id := public.place_order_with_delivery(
    jsonb_build_array(jsonb_build_object('id', p_service_id, 'qty', 1)),
    'Création automatique de CV — modèle ' || p_template,
    'digital', null, null, null, null
  );

  if v_quota_allowed then
    update public.order_items
    set unit_price_fcfa = 0
    where order_id = v_order_id and service_id = p_service_id;

    update public.orders
    set total_fcfa = 0, price_finalized = true, updated_at = now()
    where id = v_order_id and client_id = v_uid;
  else
    update public.orders
    set total_fcfa = v_price, price_finalized = true, updated_at = now()
    where id = v_order_id and client_id = v_uid;
  end if;

  select d.id into v_draft_id
  from public.cyber_cv_drafts d
  where d.client_id = v_uid and d.order_id is null and d.data = p_data
  order by d.updated_at desc limit 1;

  if v_draft_id is not null then
    update public.cyber_cv_drafts set order_id = v_order_id, updated_at = now()
    where id = v_draft_id and client_id = v_uid;
  else
    insert into public.cyber_cv_drafts(client_id, order_id, template, data)
    values(v_uid, v_order_id, p_template, p_data);
  end if;

  return v_order_id;
end;
$function$;
