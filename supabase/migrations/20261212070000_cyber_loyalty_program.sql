create table if not exists public.cyber_loyalty_settings (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false,
  points_per_1000 integer not null default 1 check (points_per_1000 between 1 and 1000),
  minimum_order_fcfa integer not null default 0 check (minimum_order_fcfa >= 0),
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
insert into public.cyber_loyalty_settings(singleton,enabled,points_per_1000,minimum_order_fcfa)
values (true,false,1,0) on conflict (singleton) do nothing;

create table if not exists public.cyber_loyalty_rewards (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  points_cost integer not null check (points_cost > 0),
  active boolean not null default true,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.cyber_loyalty_ledger (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete restrict,
  order_id uuid references public.orders(id) on delete restrict,
  payment_id uuid references public.payments(id) on delete restrict,
  reward_id uuid references public.cyber_loyalty_rewards(id) on delete restrict,
  entry_type text not null check (entry_type in ('earn','redeem','adjustment')),
  points_delta integer not null check (points_delta <> 0),
  note text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create unique index if not exists cyber_loyalty_one_earn_per_order
  on public.cyber_loyalty_ledger(order_id) where entry_type='earn' and order_id is not null;
create unique index if not exists cyber_loyalty_one_payment_award
  on public.cyber_loyalty_ledger(payment_id) where payment_id is not null and entry_type='earn';
create index if not exists cyber_loyalty_ledger_client_date
  on public.cyber_loyalty_ledger(client_id,created_at desc);

alter table public.cyber_loyalty_settings enable row level security;
alter table public.cyber_loyalty_rewards enable row level security;
alter table public.cyber_loyalty_ledger enable row level security;
drop policy if exists cyber_loyalty_settings_admin_all on public.cyber_loyalty_settings;
create policy cyber_loyalty_settings_admin_all on public.cyber_loyalty_settings
for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists cyber_loyalty_rewards_admin_all on public.cyber_loyalty_rewards;
create policy cyber_loyalty_rewards_admin_all on public.cyber_loyalty_rewards
for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists cyber_loyalty_ledger_admin_all on public.cyber_loyalty_ledger;
create policy cyber_loyalty_ledger_admin_all on public.cyber_loyalty_ledger
for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
grant select,insert,update,delete on public.cyber_loyalty_settings to authenticated;
grant select,insert,update,delete on public.cyber_loyalty_rewards to authenticated;
grant select,insert,update,delete on public.cyber_loyalty_ledger to authenticated;

create or replace function public.guard_cyber_loyalty_ledger()
returns trigger language plpgsql set search_path=''
as $$
declare v_balance bigint;
begin
  if new.points_delta < 0 then
    select coalesce(sum(points_delta),0) into v_balance
    from public.cyber_loyalty_ledger where client_id=new.client_id;
    if v_balance + new.points_delta < 0 then raise exception 'Solde de points insuffisant.'; end if;
  end if;
  return new;
end;
$$;

create or replace function public.award_cyber_loyalty_points()
returns trigger language plpgsql set search_path=''
as $$
declare
  v_client uuid;
  v_total integer;
  v_price_finalized boolean;
  v_paid bigint;
  v_enabled boolean;
  v_rate integer;
  v_minimum integer;
  v_points integer;
begin
  if new.status <> 'confirme' then return new; end if;
  if tg_op='UPDATE' and old.status='confirme' then return new; end if;
  select o.client_id,o.total_fcfa,o.price_finalized
    into v_client,v_total,v_price_finalized
  from public.orders o where o.id=new.order_id;
  if v_client is null or not coalesce(v_price_finalized,false) then return new; end if;
  select enabled,points_per_1000,minimum_order_fcfa
    into v_enabled,v_rate,v_minimum
  from public.cyber_loyalty_settings where singleton=true;
  if not coalesce(v_enabled,false) or v_total < coalesce(v_minimum,0) then return new; end if;
  select coalesce(sum(p.amount_fcfa),0) into v_paid
  from public.payments p where p.order_id=new.order_id and p.status='confirme';
  if v_paid < v_total then return new; end if;
  v_points := floor(v_total::numeric / 1000)::integer * v_rate;
  if v_points <= 0 then return new; end if;
  insert into public.cyber_loyalty_ledger(client_id,order_id,payment_id,entry_type,points_delta,note)
  values (v_client,new.order_id,new.id,'earn',v_points,'Points attribués après paiement intégral')
  on conflict do nothing;
  return new;
end;
$$;

drop trigger if exists cyber_loyalty_ledger_balance_guard on public.cyber_loyalty_ledger;
create trigger cyber_loyalty_ledger_balance_guard before insert on public.cyber_loyalty_ledger
for each row execute function public.guard_cyber_loyalty_ledger();
drop trigger if exists cyber_loyalty_payment_award on public.payments;
create trigger cyber_loyalty_payment_award after insert or update of status on public.payments
for each row execute function public.award_cyber_loyalty_points();
revoke all on function public.guard_cyber_loyalty_ledger() from public,anon;
revoke all on function public.award_cyber_loyalty_points() from public,anon;
