-- Limit public guest order submissions to three per normalized phone number per hour.
create or replace function public.enforce_cyber_guest_order_rate_limit()
returns trigger language plpgsql set search_path=''
as $$
declare v_recent integer;
begin
 select count(*)::integer into v_recent
 from public.cyber_guest_order_requests r
 where regexp_replace(r.phone,'[^0-9]','','g')=regexp_replace(new.phone,'[^0-9]','','g')
   and r.created_at>now()-interval '1 hour';
 if v_recent>=3 then raise exception 'Trop de demandes depuis ce numéro. Réessayez dans une heure ou contactez CYBER.'; end if;
 return new;
end $$;
drop trigger if exists cyber_guest_order_rate_limit on public.cyber_guest_order_requests;
create trigger cyber_guest_order_rate_limit before insert on public.cyber_guest_order_requests
for each row execute function public.enforce_cyber_guest_order_rate_limit();
revoke all on function public.enforce_cyber_guest_order_rate_limit() from public,anon,authenticated;
