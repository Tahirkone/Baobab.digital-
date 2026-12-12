-- Keep the legacy GESTION order entry point compatible while enforcing
-- the same digital-delivery availability checks as the new CLIENT RPC.
create or replace function public.place_order(p_items jsonb, p_desc text)
returns uuid
language sql
security invoker
set search_path = ''
as $function$
  select public.place_order_with_delivery(
    p_items,
    p_desc,
    'digital',
    null,
    null,
    null,
    null
  );
$function$;

revoke all on function public.place_order(jsonb, text) from public;
revoke all on function public.place_order(jsonb, text) from anon;
grant execute on function public.place_order(jsonb, text) to authenticated;
