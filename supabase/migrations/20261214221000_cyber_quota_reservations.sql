-- CYBER quota reservations: reserve before processing, commit only after success, release on failure.
-- Additive migration. It does not alter production until explicitly applied.
create table if not exists public.cyber_service_reservations (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete restrict,
  service_id uuid not null references public.cyber_subscription_services(id) on delete restrict,
  units bigint not null check (units > 0),
  period_start timestamptz not null,
  period_end timestamptz,
  reference_id text,
  status text not null default 'reserved' check (status in ('reserved','committed','released','expired')),
  expires_at timestamptz not null default (now() + interval '15 minutes'),
  created_at timestamptz not null default now(),
  finalized_at timestamptz
);
create index if not exists cyber_service_reservations_quota_lookup
  on public.cyber_service_reservations(client_id, service_id, period_start, status, expires_at);
create unique index if not exists cyber_service_reservations_idempotency
  on public.cyber_service_reservations(client_id, service_id, reference_id)
  where reference_id is not null;

alter table public.cyber_service_reservations enable row level security;
drop policy if exists cyber_reservations_read_own on public.cyber_service_reservations;
create policy cyber_reservations_read_own on public.cyber_service_reservations
  for select to authenticated using (client_id = (select auth.uid()) or (select public.is_admin()));
grant select on public.cyber_service_reservations to authenticated;
revoke insert, update, delete on public.cyber_service_reservations from anon, authenticated;

create or replace function public.reserve_cyber_service_quota(
  p_service_code text, p_units bigint default 1, p_reference_id text default null
)
returns table(reservation_id uuid, allowed boolean, reason text, used_units bigint, quota bigint, remaining_units bigint, plan_code text)
language plpgsql security definer set search_path = ''
as $$
declare
  v_client uuid := auth.uid();
  v_service public.cyber_subscription_services%rowtype;
  v_plan public.cyber_subscription_plans%rowtype;
  v_entitlement public.cyber_plan_entitlements%rowtype;
  v_override public.cyber_client_service_overrides%rowtype;
  v_existing public.cyber_service_reservations%rowtype;
  v_period_start timestamptz;
  v_period_end timestamptz;
  v_used bigint;
  v_limit bigint;
  v_max_action integer;
  v_reservation_id uuid;
begin
  if v_client is null then
    return query select null::uuid,false,'authentication_required',0::bigint,0::bigint,0::bigint,null::text; return;
  end if;
  if p_units is null or p_units <= 0 or p_units > 100000 then
    return query select null::uuid,false,'invalid_units',0::bigint,0::bigint,0::bigint,null::text; return;
  end if;
  if p_reference_id is not null and length(p_reference_id) > 200 then
    return query select null::uuid,false,'invalid_reference',0::bigint,0::bigint,0::bigint,null::text; return;
  end if;

  -- Locking the client row serializes quota checks and prevents parallel overspending.
  perform 1 from public.profiles p where p.id = v_client for update;
  if not found then
    return query select null::uuid,false,'client_not_found',0::bigint,0::bigint,0::bigint,null::text; return;
  end if;

  select * into v_service from public.cyber_subscription_services s
    where s.code = p_service_code and s.active = true;
  if not found then
    return query select null::uuid,false,'service_unavailable',0::bigint,0::bigint,0::bigint,null::text; return;
  end if;

  if p_reference_id is not null then
    select * into v_existing from public.cyber_service_reservations r
      where r.client_id = v_client and r.service_id = v_service.id and r.reference_id = p_reference_id;
    if found then
      if v_existing.status in ('reserved','committed') and
         (v_existing.status = 'committed' or v_existing.expires_at > now()) then
        return query select v_existing.id,true,
          case when v_existing.status = 'committed' then 'already_committed' else 'already_reserved' end,
          0::bigint,-1::bigint,-1::bigint,null::text;
      else
        return query select v_existing.id,false,'reference_already_used',0::bigint,0::bigint,0::bigint,null::text;
      end if;
      return;
    end if;
  end if;

  select p.* into v_plan
  from public.cyber_subscriptions sub
  join public.cyber_subscription_plans p on p.id = sub.plan_id
  where sub.client_id = v_client and sub.status = 'active'
    and sub.starts_at <= now() and (sub.ends_at is null or sub.ends_at > now())
    and p.active = true
  order by sub.ends_at desc nulls first limit 1;
  if not found then
    select * into v_plan from public.cyber_subscription_plans
      where code = 'gratuit' and active = true and published = true;
  end if;
  if v_plan.id is null then
    return query select null::uuid,false,'no_active_plan',0::bigint,0::bigint,0::bigint,null::text; return;
  end if;

  select * into v_override from public.cyber_client_service_overrides o
    where o.client_id = v_client and o.service_id = v_service.id and o.enabled = true
      and o.starts_at <= now() and (o.ends_at is null or o.ends_at > now())
    order by o.created_at desc limit 1;
  if found then
    v_limit := v_override.quota;
    v_max_action := v_override.max_units_per_action;
  else
    select * into v_entitlement from public.cyber_plan_entitlements e
      where e.plan_id = v_plan.id and e.service_id = v_service.id and e.enabled = true;
    if not found then
      return query select null::uuid,false,'not_included_in_plan',0::bigint,0::bigint,0::bigint,v_plan.code; return;
    end if;
    v_limit := v_entitlement.quota;
    v_max_action := v_entitlement.max_units_per_action;
  end if;
  if v_max_action is not null and p_units > v_max_action then
    return query select null::uuid,false,'action_limit_reached',0::bigint,coalesce(v_limit,-1),0::bigint,v_plan.code; return;
  end if;

  select coalesce(sub.starts_at,date_trunc('month',now())),
         coalesce(sub.ends_at,date_trunc('month',now()) + interval '1 month')
    into v_period_start,v_period_end
    from (select s.starts_at,s.ends_at from public.cyber_subscriptions s
      where s.client_id = v_client and s.plan_id = v_plan.id and s.status = 'active'
        and s.starts_at <= now() and (s.ends_at is null or s.ends_at > now())
      order by s.ends_at desc nulls first limit 1) sub;
  if v_period_start is null then
    v_period_start := date_trunc('month',now());
    v_period_end := date_trunc('month',now()) + interval '1 month';
  end if;

  select coalesce(sum(u.units),0) into v_used from public.cyber_service_usage u
    where u.client_id = v_client and u.service_id = v_service.id and u.period_start = v_period_start;
  v_used := v_used + coalesce((
    select sum(r.units) from public.cyber_service_reservations r
    where r.client_id = v_client and r.service_id = v_service.id
      and r.period_start = v_period_start and r.status = 'reserved' and r.expires_at > now()
  ),0);
  if v_limit is not null and v_used + p_units > v_limit then
    return query select null::uuid,false,'quota_exceeded',v_used,v_limit,greatest(v_limit-v_used,0),v_plan.code; return;
  end if;

  insert into public.cyber_service_reservations(client_id,service_id,units,period_start,period_end,reference_id)
    values(v_client,v_service.id,p_units,v_period_start,v_period_end,p_reference_id)
    returning id into v_reservation_id;
  return query select v_reservation_id,true,'reserved',v_used+p_units,coalesce(v_limit,-1),
    case when v_limit is null then -1 else greatest(v_limit-v_used-p_units,0) end,v_plan.code;
end;
$$;

create or replace function public.commit_cyber_service_reservation(p_reservation_id uuid)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  v_client uuid := auth.uid();
  v_reservation public.cyber_service_reservations%rowtype;
begin
  if v_client is null then return 'authentication_required'; end if;
  perform 1 from public.profiles p where p.id = v_client for update;
  update public.cyber_service_reservations r
    set status = 'committed', finalized_at = now()
    where r.id = p_reservation_id and r.client_id = v_client
      and r.status = 'reserved' and r.expires_at > now()
    returning r.* into v_reservation;
  if not found then
    if exists(select 1 from public.cyber_service_reservations r
      where r.id = p_reservation_id and r.client_id = v_client and r.status = 'committed') then
      return 'already_committed';
    end if;
    update public.cyber_service_reservations r set status = 'expired', finalized_at = now()
      where r.id = p_reservation_id and r.client_id = v_client and r.status = 'reserved' and r.expires_at <= now();
    return 'reservation_not_active';
  end if;
  insert into public.cyber_service_usage(client_id,service_id,units,period_start,period_end,reference_id)
    values(v_reservation.client_id,v_reservation.service_id,v_reservation.units,
      v_reservation.period_start,v_reservation.period_end,v_reservation.reference_id);
  return 'committed';
end;
$$;

create or replace function public.release_cyber_service_reservation(p_reservation_id uuid)
returns text language plpgsql security definer set search_path = ''
as $$
declare v_client uuid := auth.uid();
begin
  if v_client is null then return 'authentication_required'; end if;
  update public.cyber_service_reservations r
    set status = 'released', finalized_at = now()
    where r.id = p_reservation_id and r.client_id = v_client and r.status = 'reserved';
  if found then return 'released'; end if;
  if exists(select 1 from public.cyber_service_reservations r
    where r.id = p_reservation_id and r.client_id = v_client and r.status = 'released') then return 'already_released'; end if;
  if exists(select 1 from public.cyber_service_reservations r
    where r.id = p_reservation_id and r.client_id = v_client and r.status = 'committed') then return 'already_committed'; end if;
  return 'reservation_not_active';
end;
$$;

revoke all on function public.reserve_cyber_service_quota(text,bigint,text) from public, anon;
revoke all on function public.commit_cyber_service_reservation(uuid) from public, anon;
revoke all on function public.release_cyber_service_reservation(uuid) from public, anon;
grant execute on function public.reserve_cyber_service_quota(text,bigint,text) to authenticated;
grant execute on function public.commit_cyber_service_reservation(uuid) to authenticated;
grant execute on function public.release_cyber_service_reservation(uuid) to authenticated;
