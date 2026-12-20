-- Remove SECURITY DEFINER behavior from the public popularity view.
-- The view now runs with the querying user's privileges and respects source-table RLS.
create or replace view public.client_popular_services
with (security_invoker = true, security_barrier = true)
as
select
  oi.service_id,
  count(distinct o.id)::integer as order_count,
  coalesce(sum(oi.quantity), 0)::integer as quantity
from public.order_items as oi
join public.orders as o on o.id = oi.order_id
join public.services as s on s.id = oi.service_id
where o.status <> 'annulee'
  and o.created_by = 'client'
  and o.created_at >= now() - interval '30 days'
  and s.active is true
  and s.kind = 'prestation'
group by oi.service_id
having count(distinct o.id) >= 2;

revoke all on public.client_popular_services from public;
grant select on public.client_popular_services to anon, authenticated;
