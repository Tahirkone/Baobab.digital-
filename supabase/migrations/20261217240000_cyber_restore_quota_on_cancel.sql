-- Restore subscription quota when an unpaid client order is cancelled.
-- Keep the original usage row for audit; mark it reversed instead of deleting it.

alter table public.cyber_service_usage
  add column if not exists reversed_at timestamptz,
  add column if not exists reversal_reason text;

create index if not exists idx_cyber_service_usage_active_period
  on public.cyber_service_usage(client_id, service_id, period_start)
  where reversed_at is null;

create or replace function public.consume_cyber_service_quota(
  p_service_code text,
  p_units bigint default 1,
  p_reference_id text default null
)
returns table(allowed boolean, reason text, used_units bigint, quota bigint, remaining_units bigint, plan_code text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_client uuid := auth.uid();
  v_service public.cyber_subscription_services%rowtype;
  v_plan public.cyber_subscription_plans%rowtype;
  v_entitlement public.cyber_plan_entitlements%rowtype;
  v_override public.cyber_client_service_overrides%rowtype;
  v_period_start timestamptz;
  v_period_end timestamptz;
  v_used bigint;
  v_limit bigint;
  v_max_action integer;
begin
  if v_client is null then
    return query select false, 'authentication_required', 0::bigint, 0::bigint, 0::bigint, null::text; return;
  end if;
  if p_units is null or p_units <= 0 or p_units > 100000 then
    return query select false, 'invalid_units', 0::bigint, 0::bigint, 0::bigint, null::text; return;
  end if;

  select * into v_service
  from public.cyber_subscription_services s
  where s.code = p_service_code and s.active = true;
  if not found then
    return query select false, 'service_unavailable', 0::bigint, 0::bigint, 0::bigint, null::text; return;
  end if;

  select p.* into v_plan
  from public.cyber_subscriptions sub
  join public.cyber_subscription_plans p on p.id = sub.plan_id
  where sub.client_id = v_client
    and sub.status = 'active'
    and sub.starts_at <= now()
    and (sub.ends_at is null or sub.ends_at > now())
    and p.active = true
  order by sub.ends_at desc nulls first
  limit 1;

  if not found then
    return query select false, 'no_active_plan', 0::bigint, 0::bigint, 0::bigint, null::text; return;
  end if;

  select * into v_override
  from public.cyber_client_service_overrides o
  where o.client_id = v_client
    and o.service_id = v_service.id
    and o.enabled = true
    and o.starts_at <= now()
    and (o.ends_at is null or o.ends_at > now())
  order by o.created_at desc
  limit 1;

  if found then
    v_limit := v_override.quota;
    v_max_action := v_override.max_units_per_action;
  else
    select * into v_entitlement
    from public.cyber_plan_entitlements e
    where e.plan_id = v_plan.id
      and e.service_id = v_service.id
      and e.enabled = true;
    if not found then
      return query select false, 'not_included_in_plan', 0::bigint, 0::bigint, 0::bigint, v_plan.code; return;
    end if;
    v_limit := v_entitlement.quota;
    v_max_action := v_entitlement.max_units_per_action;
  end if;

  if v_max_action is not null and p_units > v_max_action then
    return query select false, 'action_limit_reached', 0::bigint, coalesce(v_limit, -1), 0::bigint, v_plan.code; return;
  end if;

  select sub.starts_at, sub.ends_at
  into v_period_start, v_period_end
  from public.cyber_subscriptions sub
  where sub.client_id = v_client
    and sub.plan_id = v_plan.id
    and sub.status = 'active'
    and sub.starts_at <= now()
    and (sub.ends_at is null or sub.ends_at > now())
  order by sub.ends_at desc nulls first
  limit 1;

  if v_period_start is null then
    return query select false, 'no_active_plan', 0::bigint, 0::bigint, 0::bigint, null::text; return;
  end if;

  perform 1 from public.profiles p where p.id = v_client for update;
  select coalesce(sum(u.units), 0)
  into v_used
  from public.cyber_service_usage u
  where u.client_id = v_client
    and u.service_id = v_service.id
    and u.period_start = v_period_start
    and u.reversed_at is null;

  if v_limit is not null and v_used + p_units > v_limit then
    return query select false, 'quota_exceeded', v_used, v_limit, greatest(v_limit - v_used, 0), v_plan.code; return;
  end if;

  insert into public.cyber_service_usage(client_id, service_id, units, period_start, period_end, reference_id)
  values(v_client, v_service.id, p_units, v_period_start, v_period_end, p_reference_id);

  return query select true, 'allowed', v_used + p_units, coalesce(v_limit, -1),
    case when v_limit is null then -1 else greatest(v_limit - v_used - p_units, 0) end, v_plan.code;
end;
$$;

create or replace function public.restore_cyber_quota_on_order_cancellation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'annulee' and old.status is distinct from new.status then
    -- Never restore quota for an order that has already been paid.
    if exists (
      select 1 from public.payments p
      where p.order_id = new.id and p.status = 'confirme'
    ) then
      return new;
    end if;

    update public.cyber_service_usage u
       set reversed_at = now(),
           reversal_reason = 'order_cancelled'
      from public.order_items oi
     where oi.order_id = new.id
       and u.client_id = new.client_id
       and u.reference_id = new.id::text || ':' || oi.service_id::text
       and u.reversed_at is null;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_restore_cyber_quota_on_order_cancellation on public.orders;
create trigger trg_restore_cyber_quota_on_order_cancellation
after update of status on public.orders
for each row
execute function public.restore_cyber_quota_on_order_cancellation();

comment on column public.cyber_service_usage.reversed_at is
  'Set when an unpaid order using this quota is cancelled; the usage row remains for audit.';
comment on column public.cyber_service_usage.reversal_reason is
  'Reason why a previously consumed quota usage was reversed.';
