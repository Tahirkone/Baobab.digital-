-- Snapshot delivery fees and securely create orders with a selected delivery method.
alter table public.orders
  add column if not exists delivery_fee_fcfa integer not null default 0
    check (delivery_fee_fcfa >= 0);

create or replace function public.place_order_with_delivery(
  p_items jsonb,
  p_desc text,
  p_delivery_method text default 'digital',
  p_delivery_city text default null,
  p_delivery_address text default null,
  p_delivery_instructions text default null,
  p_pickup_point_id uuid default null
)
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
  v_settings record;
  v_city text;
  v_address text;
  v_fee integer := 0;
  v_status text := 'non_requise';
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

  select count(*) into v_requested_count from jsonb_array_elements(p_items);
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

  select * into v_settings from public.app_settings where id = 1;
  if not found then raise exception 'Paramètres CYBER indisponibles'; end if;

  if p_delivery_method = 'digital' then
    if not coalesce(v_settings.delivery_digital_enabled, true) then
      raise exception 'La livraison numérique est momentanément indisponible';
    end if;
    if p_delivery_city is not null or p_delivery_address is not null or p_pickup_point_id is not null then
      raise exception 'Informations de livraison non nécessaires pour le numérique';
    end if;
  elsif p_delivery_method = 'home' then
    if not coalesce(v_settings.delivery_home_enabled, false) then
      raise exception 'La livraison à domicile est momentanément indisponible';
    end if;
    if nullif(trim(coalesce(p_delivery_city, '')), '') is null
       or nullif(trim(coalesce(p_delivery_address, '')), '') is null
       or length(trim(p_delivery_address)) < 5
       or length(trim(p_delivery_address)) > 500 then
      raise exception 'Ville et adresse complète obligatoires pour la livraison à domicile';
    end if;
    if not exists (
      select 1 from unnest(coalesce(v_settings.delivery_home_cities, array[]::text[])) c
      where lower(trim(c)) = lower(trim(p_delivery_city))
    ) then
      raise exception 'Cette ville ne fait pas partie des zones de livraison';
    end if;
    if p_pickup_point_id is not null then raise exception 'Point de retrait non applicable'; end if;
    v_city := trim(p_delivery_city);
    v_address := trim(p_delivery_address);
    v_fee := coalesce(v_settings.delivery_home_fee_fcfa, 0);
    v_status := 'a_preparer';
  elsif p_delivery_method = 'pickup' then
    if not coalesce(v_settings.delivery_pickup_enabled, false) then
      raise exception 'Le retrait en point officiel est momentanément indisponible';
    end if;
    if p_pickup_point_id is null then raise exception 'Choisissez un point de retrait'; end if;
    select city, address into v_city, v_address
    from public.cyber_pickup_points
    where id = p_pickup_point_id and active = true;
    if not found then raise exception 'Ce point de retrait n’est plus disponible'; end if;
    if p_delivery_city is not null or p_delivery_address is not null then
      raise exception 'Les informations du point de retrait sont définies par CYBER';
    end if;
    v_status := 'a_preparer';
  else
    raise exception 'Mode de livraison invalide';
  end if;

  if length(coalesce(p_delivery_instructions, '')) > 500 then
    raise exception 'Les instructions de livraison sont trop longues';
  end if;

  select coalesce(max(percent), 0) into v_percent
  from public.promotions
  where active
    and (starts_at is null or starts_at <= now())
    and (ends_at is null or ends_at >= now());
  if v_percent < 0 or v_percent > 100 then raise exception 'Promotion invalide'; end if;

  for v_item in
    select s.id, s.name, s.indicative_price_fcfa as base_price,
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
    if v_total > 2147483647 then raise exception 'Montant total trop élevé'; end if;
    insert into public.order_items(order_id, service_id, name_snapshot, unit_price_fcfa, quantity)
    values (null, v_item.id, v_item.name, v_unit_price::integer, v_item.quantity);
  end loop;

  -- Create the order and attach its items after validation.
  insert into public.orders(
    client_id, description, total_fcfa, delivery_method, delivery_status,
    delivery_city, delivery_address, delivery_instructions, pickup_point_id, delivery_fee_fcfa
  )
  values (
    auth.uid(), nullif(left(trim(coalesce(p_desc, '')), 2000), ''),
    (v_total + v_fee)::integer, p_delivery_method, v_status,
    v_city, v_address, nullif(trim(coalesce(p_delivery_instructions, '')), ''),
    case when p_delivery_method = 'pickup' then p_pickup_point_id else null end, v_fee
  )
  returning id into v_order_id;

  -- Reassign the newly inserted order items to this order.
  update public.order_items set order_id = v_order_id
  where order_id is null and created_at >= now() - interval '1 minute';

  return v_order_id;
end;
$function$;

revoke all on function public.place_order_with_delivery(jsonb,text,text,text,text,text,uuid) from public;
revoke all on function public.place_order_with_delivery(jsonb,text,text,text,text,text,uuid) from anon;
grant execute on function public.place_order_with_delivery(jsonb,text,text,text,text,text,uuid) to authenticated;
