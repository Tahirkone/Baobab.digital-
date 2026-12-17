-- Les prestations incluses dans un forfait actif sont gratuites pour le client.
-- Le quota est consommé par le mécanisme existant ; le prix de la ligne devient nul.
create or replace function public.enforce_cyber_order_item_quota()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_client_id uuid;
  v_role text;
  v_service_code text;
  v_result record;
begin
  if new.order_id is null or new.service_id is null then
    return new;
  end if;

  select o.client_id into v_client_id
  from public.orders o
  where o.id = new.order_id;

  -- Admin-created and system-created orders do not consume client plan quotas.
  if v_client_id is null or v_client_id is distinct from auth.uid() then
    return new;
  end if;

  select p.role into v_role
  from public.profiles p
  where p.id = v_client_id;

  if v_role is distinct from 'client' then
    return new;
  end if;

  select m.quota_service_code into v_service_code
  from public.cyber_order_service_quota_map m
  where m.service_id = new.service_id;

  if v_service_code is null then
    return new;
  end if;

  select * into v_result
  from public.consume_cyber_service_quota(
    v_service_code,
    greatest(coalesce(new.quantity, 1), 1)::bigint,
    new.order_id::text || ':' || new.service_id::text
  );

  if not coalesce(v_result.allowed, false) then
    if v_result.reason = 'quota_exceeded' then
      raise exception 'Votre quota pour ce service est épuisé. Choisissez une formule adaptée ou réessayez à la prochaine période.';
    elsif v_result.reason = 'action_limit_reached' then
      raise exception 'La quantité demandée dépasse la limite autorisée pour une commande.';
    elsif v_result.reason = 'not_included_in_plan' then
      raise exception 'Ce service n’est pas inclus dans votre formule actuelle.';
    elsif v_result.reason = 'no_active_plan' then
      raise exception 'Aucune formule active ne permet cette commande. Contactez CYBER.';
    else
      raise exception 'Impossible de vérifier votre quota (%). Contactez CYBER.', coalesce(v_result.reason, 'erreur inconnue');
    end if;
  end if;

  -- Une ligne couverte par un quota actif ne doit pas être facturée.
  new.unit_price_fcfa := 0;
  return new;
end;
$function$;

-- Le total doit refléter les prix réellement insérés dans order_items.
-- Les commandes entièrement couvertes sont finalisées à 0 FCFA sans paiement.
create or replace function public.apply_cyber_subscription_covered_order_total()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_has_quota_usage boolean;
  v_all_items_covered boolean;
  v_items_total bigint;
begin
  select exists (
    select 1
    from public.order_items oi
    join public.cyber_service_usage u
      on u.client_id = new.client_id
     and u.reference_id = oi.order_id::text || ':' || oi.service_id::text
    where oi.order_id = new.id
  ) into v_has_quota_usage;

  if not v_has_quota_usage then
    return new;
  end if;

  select
    coalesce(bool_and(coalesce(oi.unit_price_fcfa, 0) = 0), false),
    coalesce(sum(coalesce(oi.unit_price_fcfa, 0)::bigint * greatest(coalesce(oi.quantity, 1), 1)), 0)
  into v_all_items_covered, v_items_total
  from public.order_items oi
  where oi.order_id = new.id;

  if v_all_items_covered then
    new.total_fcfa := 0;
    new.price_finalized := true;
  elsif old.price_finalized = false and new.price_finalized = false then
    new.total_fcfa := (v_items_total + coalesce(new.delivery_fee_fcfa, 0))::integer;
  end if;

  return new;
end;
$function$;

drop trigger if exists zz_cyber_subscription_covered_order_total on public.orders;
create trigger zz_cyber_subscription_covered_order_total
before update of total_fcfa, price_finalized on public.orders
for each row
execute function public.apply_cyber_subscription_covered_order_total();
