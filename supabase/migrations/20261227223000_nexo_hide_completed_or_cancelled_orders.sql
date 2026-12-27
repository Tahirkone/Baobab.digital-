-- Allow clients to hide their own completed as well as cancelled orders.
-- Keep the existing SECURITY DEFINER ownership check and preserve function ACLs.
create or replace function public.client_hide_cancelled_order(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null then
    raise exception 'Authentification requise';
  end if;

  update public.orders
     set client_hidden_at = pg_catalog.now()
   where id = p_order_id
     and client_id = auth.uid()
     and status in ('annulee', 'terminee')
     and client_hidden_at is null;

  if not found then
    raise exception 'Seules vos commandes terminées ou annulées peuvent être masquées';
  end if;
end;
$function$;
