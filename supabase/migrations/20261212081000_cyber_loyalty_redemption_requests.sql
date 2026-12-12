create table if not exists public.cyber_loyalty_redemption_requests (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete restrict,
  reward_id uuid not null references public.cyber_loyalty_rewards(id) on delete restrict,
  points_cost integer not null check (points_cost > 0),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  client_note text,
  admin_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  processed_by uuid references auth.users(id)
);
create index if not exists cyber_loyalty_redemptions_status_date on public.cyber_loyalty_redemption_requests(status,created_at desc);
alter table public.cyber_loyalty_redemption_requests enable row level security;
drop policy if exists cyber_loyalty_redemptions_admin_all on public.cyber_loyalty_redemption_requests;
create policy cyber_loyalty_redemptions_admin_all on public.cyber_loyalty_redemption_requests
for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists cyber_loyalty_redemptions_client_read_own on public.cyber_loyalty_redemption_requests;
create policy cyber_loyalty_redemptions_client_read_own on public.cyber_loyalty_redemption_requests
for select to authenticated using (client_id=(select auth.uid()));
drop policy if exists cyber_loyalty_redemptions_client_insert_own on public.cyber_loyalty_redemption_requests;
create policy cyber_loyalty_redemptions_client_insert_own on public.cyber_loyalty_redemption_requests
for insert to authenticated with check (client_id=(select auth.uid()) and status='pending');

create or replace function public.validate_cyber_loyalty_redemption_request()
returns trigger language plpgsql set search_path=''
as $$
declare v_active boolean; v_cost integer; v_balance bigint;
begin
  perform 1 from public.profiles where id=new.client_id for update;
  select active,points_cost into v_active,v_cost from public.cyber_loyalty_rewards where id=new.reward_id;
  if not coalesce(v_active,false) or v_cost is null or new.points_cost<>v_cost then raise exception 'Cette récompense n’est plus disponible.'; end if;
  select coalesce(sum(points_delta),0) into v_balance from public.cyber_loyalty_ledger where client_id=new.client_id;
  if v_balance < new.points_cost then raise exception 'Solde de points insuffisant.'; end if;
  return new;
end;
$$;

create or replace function public.process_cyber_loyalty_redemption(p_request_id uuid,p_approve boolean,p_note text default null)
returns void language plpgsql set search_path=''
as $$
declare v_req public.cyber_loyalty_redemption_requests%rowtype; v_title text;
begin
  if not public.is_admin() then raise exception 'Accès administrateur requis.'; end if;
  select * into v_req from public.cyber_loyalty_redemption_requests where id=p_request_id for update;
  if not found or v_req.status<>'pending' then raise exception 'Demande introuvable ou déjà traitée.'; end if;
  if p_approve then
    select title into v_title from public.cyber_loyalty_rewards where id=v_req.reward_id and active=true;
    if v_title is null then raise exception 'La récompense n’est plus active.'; end if;
    insert into public.cyber_loyalty_ledger(client_id,reward_id,entry_type,points_delta,note,created_by)
    values(v_req.client_id,v_req.reward_id,'redeem',-v_req.points_cost,'Récompense utilisée : '||v_title,auth.uid());
    update public.cyber_loyalty_redemption_requests set status='approved',admin_note=nullif(trim(coalesce(p_note,'')),''),processed_by=auth.uid(),updated_at=now() where id=p_request_id;
  else
    update public.cyber_loyalty_redemption_requests set status='rejected',admin_note=nullif(trim(coalesce(p_note,'')),''),processed_by=auth.uid(),updated_at=now() where id=p_request_id;
  end if;
end;
$$;

drop trigger if exists cyber_loyalty_redemption_validate on public.cyber_loyalty_redemption_requests;
create trigger cyber_loyalty_redemption_validate before insert on public.cyber_loyalty_redemption_requests
for each row execute function public.validate_cyber_loyalty_redemption_request();
revoke all on function public.validate_cyber_loyalty_redemption_request() from public,anon;
revoke all on function public.process_cyber_loyalty_redemption(uuid,boolean,text) from public,anon;
grant execute on function public.process_cyber_loyalty_redemption(uuid,boolean,text) to authenticated;
