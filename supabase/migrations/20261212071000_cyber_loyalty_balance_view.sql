create or replace view public.cyber_loyalty_balances
with (security_invoker=true)
as
select client_id,coalesce(sum(points_delta),0)::bigint as points_balance
from public.cyber_loyalty_ledger
group by client_id;
grant select on public.cyber_loyalty_balances to authenticated;

create or replace function public.guard_cyber_loyalty_ledger()
returns trigger language plpgsql set search_path=''
as $$
declare v_balance bigint;
begin
  perform 1 from public.profiles where id=new.client_id for update;
  if new.points_delta < 0 then
    select coalesce(sum(points_delta),0) into v_balance
    from public.cyber_loyalty_ledger where client_id=new.client_id;
    if v_balance + new.points_delta < 0 then raise exception 'Solde de points insuffisant.'; end if;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_cyber_loyalty_ledger() from public,anon;
