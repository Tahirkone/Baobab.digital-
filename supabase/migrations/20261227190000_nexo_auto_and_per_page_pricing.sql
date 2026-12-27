-- NEXO: finalize client orders automatically when every service has a direct price.
-- Per-page services use indicative_price_fcfa as the rate and order_items.quantity
-- as the requested page count. Orders containing "from" or "admin" services
-- still require the administrator to confirm the final amount.
create or replace function public.nexo_finalize_auto_priced_client_order_item()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_client_id uuid;
  v_created_by text;
  v_delivery_fee integer;
  v_all_auto boolean;
  v_items_total bigint;
begin
  if new.service_id is null then
    return new;
  end if;

  select o.client_id, coalesce(o.created_by, 'client'), coalesce(o.delivery_fee_fcfa, 0)
    into v_client_id, v_created_by, v_delivery_fee
  from public.orders o
  where o.id = new.order_id;

  if v_client_id is null or v_created_by <> 'client' then
    return new;
  end if;

  select
    coalesce(bool_and(s.pricing_type in ('fixed', 'per_page')), false),
    coalesce(sum(oi.unit_price_fcfa::bigint * greatest(coalesce(oi.quantity, 1), 1)), 0)
  into v_all_auto, v_items_total
  from public.order_items oi
  left join public.services s on s.id = oi.service_id
  where oi.order_id = new.order_id;

  if v_items_total + v_delivery_fee > 2147483647 then
    raise exception 'Montant total trop élevé';
  end if;

  update public.orders
     set total_fcfa = (v_items_total + v_delivery_fee)::integer,
         price_finalized = v_all_auto,
         updated_at = now()
   where id = new.order_id;

  return new;
end;
$function$;

revoke all on function public.nexo_finalize_auto_priced_client_order_item() from public, anon, authenticated;

drop trigger if exists nexo_finalize_auto_priced_client_order_item on public.order_items;
create trigger nexo_finalize_auto_priced_client_order_item
after insert on public.order_items
for each row
execute function public.nexo_finalize_auto_priced_client_order_item();

comment on function public.nexo_finalize_auto_priced_client_order_item() is
  'Automatically finalizes client orders made only of fixed or per-page services; keeps from/admin services pending for administrator price confirmation.';
comment on column public.services.pricing_type is
  'fixed: direct unit price; per_page: direct price multiplied by requested page count; from/admin: administrator confirms the final price.';
