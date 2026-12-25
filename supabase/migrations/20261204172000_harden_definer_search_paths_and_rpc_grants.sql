-- Harden SECURITY DEFINER routines against search_path object shadowing.
-- Keep is_admin executable by anon because public catalog/news RLS policies call it;
-- it returns false for anonymous sessions because auth.uid() is NULL.
-- The order RPCs remain authenticated-only and enforce ownership/validation internally.

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'admin'
  );
$function$;

create or replace function public.cancel_order(oid uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null then
    raise exception 'Connexion requise';
  end if;

  if length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Veuillez indiquer un motif d’annulation.';
  end if;

  update public.orders
     set status = 'annulee',
         cancellation_reason = left(trim(p_reason), 500)
   where id = oid
     and client_id = auth.uid()
     and status in ('nouvelle_demande','en_cours')
     and not exists (
       select 1 from public.payments p
       where p.order_id = oid and p.status = 'confirme'
     );

  if not found then
    raise exception 'Cette commande ne peut plus être annulée.';
  end if;
end;
$function$;

create or replace function public.place_order(p_items jsonb, p_desc text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_order_id uuid;
  v_percent integer;
  v_total bigint := 0;
  v_item record;
  v_unit_price bigint;
  v_requested_count integer;
  v_valid_count integer;
begin
  if auth.uid() is null then
    raise exception 'Connexion requise';
  end if;

  if jsonb_typeof(p_items) is distinct from 'array'
     or jsonb_array_length(p_items) < 1
     or jsonb_array_length(p_items) > 20 then
    raise exception 'Panier invalide : 1 à 20 prestations maximum';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_items) as e(x)
    where jsonb_typeof(e.x) is distinct from 'object'
       or jsonb_typeof(e.x->'id') is distinct from 'number'
       or (e.x->>'id') !~ '^[1-9][0-9]*$'
       or (e.x->>'id')::numeric > 2147483647
       or (e.x ? 'qty' and (
            jsonb_typeof(e.x->'qty') is distinct from 'number'
            or (e.x->>'qty') !~ '^[0-9]+$'
            or (e.x->>'qty')::numeric < 1
            or (e.x->>'qty')::numeric > 99
       ))
  ) then
    raise exception 'Article ou quantité invalide';
  end if;

  select count(*) into v_requested_count
  from jsonb_array_elements(p_items);

  if (
    select count(distinct (e.x->>'id')::integer)
    from jsonb_array_elements(p_items) as e(x)
  ) <> v_requested_count then
    raise exception 'Une prestation ne peut apparaître qu’une seule fois dans le panier';
  end if;

  select count(*) into v_valid_count
  from jsonb_array_elements(p_items) as e(x)
  join public.services s on s.id = (e.x->>'id')::integer
  where s.active = true;

  if v_valid_count <> v_requested_count then
    raise exception 'Une ou plusieurs prestations sont indisponibles';
  end if;

  select coalesce(max(percent), 0)
    into v_percent
    from public.promotions
   where active
     and (starts_at is null or starts_at <= now())
     and (ends_at is null or ends_at >= now());

  if v_percent < 0 or v_percent > 100 then
    raise exception 'Promotion invalide';
  end if;

  insert into public.orders(client_id, description, total_fcfa)
  values (auth.uid(), nullif(left(trim(coalesce(p_desc, '')), 2000), ''), 0)
  returning id into v_order_id;

  for v_item in
    select s.id,
           s.name,
           s.indicative_price_fcfa as base_price,
           coalesce((e.x->>'qty')::integer, 1) as quantity
      from jsonb_array_elements(p_items) as e(x)
      join public.services s on s.id = (e.x->>'id')::integer
     where s.active = true
  loop
    if v_item.base_price is null or v_item.base_price < 0 then
      raise exception 'Tarif invalide pour une prestation';
    end if;

    v_unit_price := (v_item.base_price::bigint * (100 - v_percent)) / 100;
    v_total := v_total + (v_unit_price * v_item.quantity);

    if v_total > 2147483647 then
      raise exception 'Montant total trop élevé';
    end if;

    insert into public.order_items(order_id, service_id, name_snapshot, unit_price_fcfa, quantity)
    values (v_order_id, v_item.id, v_item.name, v_unit_price::integer, v_item.quantity);
  end loop;

  update public.orders
     set total_fcfa = v_total::integer
   where id = v_order_id;

  return v_order_id;
end;
$function$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

revoke all on function public.cancel_order(uuid,text) from public;
revoke all on function public.cancel_order(uuid,text) from anon;
grant execute on function public.cancel_order(uuid,text) to authenticated;

revoke all on function public.place_order(jsonb,text) from public;
revoke all on function public.place_order(jsonb,text) from anon;
grant execute on function public.place_order(jsonb,text) to authenticated;
