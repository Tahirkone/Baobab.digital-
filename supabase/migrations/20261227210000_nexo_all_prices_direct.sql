-- NEXO: all service prices are automatic and directly payable.
-- The only supported pricing modes are a fixed unit price or a per-page price.

update public.services
set pricing_type = 'fixed',
    starting_price_fcfa = null
where pricing_type = 'from';

alter table public.services
  drop constraint if exists services_pricing_type_direct_check;

alter table public.services
  add constraint services_pricing_type_direct_check
  check (pricing_type in ('fixed', 'per_page'));

-- Finalize legacy client orders whose catalogue items now have direct prices.
with totals as (
  select
    o.id,
    coalesce(sum(oi.unit_price_fcfa::bigint * greatest(coalesce(oi.quantity, 1), 1)), 0)
      + coalesce(o.delivery_fee_fcfa, 0) as total
  from public.orders o
  join public.order_items oi on oi.order_id = o.id
  join public.services s on s.id = oi.service_id
  where o.client_id is not null
    and coalesce(o.created_by, 'client') = 'client'
    and o.price_finalized = false
  group by o.id, o.delivery_fee_fcfa
  having bool_and(s.pricing_type in ('fixed', 'per_page'))
)
update public.orders o
set total_fcfa = t.total::integer,
    price_finalized = true,
    updated_at = now()
from totals t
where o.id = t.id
  and t.total between 0 and 2147483647;
