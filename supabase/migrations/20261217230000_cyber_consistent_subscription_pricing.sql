-- CYBER: align subscription coverage with the paid-order fallback.
-- No client orders, payments, subscriptions or usage history are deleted.

-- The no-subscription access remains available for the app, but it must not
-- make CV/letter services unlimited and free.
update public.cyber_plan_entitlements e
set enabled = false
from public.cyber_subscription_plans p,
     public.cyber_subscription_services s
where e.plan_id = p.id
  and e.service_id = s.id
  and p.code = 'gratuit'
  and s.code in ('cv_creation', 'letter_creation');

-- Order coverage requires a real, currently active subscription.
-- A missing plan, missing entitlement or exhausted quota is not a free order:
-- the service keeps its normal catalog price and can be paid normally.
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
    and p.published = true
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
    and u.period_start = v_period_start;

  if v_limit is not null and v_used + p_units > v_limit then
    return query select false, 'quota_exceeded', v_used, v_limit, greatest(v_limit - v_used, 0), v_plan.code; return;
  end if;

  insert into public.cyber_service_usage(client_id, service_id, units, period_start, period_end, reference_id)
  values(v_client, v_service.id, p_units, v_period_start, v_period_end, p_reference_id);

  return query select true, 'allowed', v_used + p_units, coalesce(v_limit, -1),
    case when v_limit is null then -1 else greatest(v_limit - v_used - p_units, 0) end, v_plan.code;
end;
$$;

-- Apply quota coverage only when the active plan actually grants it.
-- Otherwise retain the normal service price instead of blocking the order.
create or replace function public.enforce_cyber_order_item_quota()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_client_id uuid;
  v_role text;
  v_service_code text;
  v_result record;
begin
  if new.order_id is null or new.service_id is null then
    return new;
  end if;

  select o.client_id into v_client_id
  from public.orders o
  where o.id = new.order_id;

  -- Admin-created and system-created orders do not consume client plan quotas.
  if v_client_id is null or v_client_id is distinct from auth.uid() then
    return new;
  end if;

  select p.role into v_role
  from public.profiles p
  where p.id = v_client_id;

  if v_role is distinct from 'client' then
    return new;
  end if;

  select m.quota_service_code into v_service_code
  from public.cyber_order_service_quota_map m
  where m.service_id = new.service_id;

  if v_service_code is null then
    return new;
  end if;

  select * into v_result
  from public.consume_cyber_service_quota(
    v_service_code,
    greatest(coalesce(new.quantity, 1), 1)::bigint,
    new.order_id::text || ':' || new.service_id::text
  );

  if coalesce(v_result.allowed, false) then
    new.unit_price_fcfa := 0;
    return new;
  end if;

  if v_result.reason in (
    'no_active_plan',
    'not_included_in_plan',
    'quota_exceeded',
    'action_limit_reached',
    'service_unavailable'
  ) then
    -- No coverage: the client can still order and pay the ordinary price.
    return new;
  end if;

  raise exception 'Impossible de vérifier votre forfait (%). Réessayez ou contactez CYBER.',
    coalesce(v_result.reason, 'erreur inconnue');
end;
$function$;

-- Recalculate covered orders from their actual line prices. Delivery remains
-- chargeable even when every service line is covered by the subscription.
create or replace function public.apply_cyber_subscription_covered_order_total()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_has_quota_usage boolean;
  v_all_items_covered boolean;
  v_items_total bigint;
begin
  select exists (
    select 1
    from public.order_items oi
    join public.cyber_service_usage u
      on u.client_id = new.client_id
     and u.reference_id = oi.order_id::text || ':' || oi.service_id::text
    where oi.order_id = new.id
  ) into v_has_quota_usage;

  if not v_has_quota_usage then
    return new;
  end if;

  select
    coalesce(bool_and(oi.unit_price_fcfa = 0), false),
    coalesce(sum(oi.unit_price_fcfa::bigint * greatest(coalesce(oi.quantity, 1), 1)), 0)
  into v_all_items_covered, v_items_total
  from public.order_items oi
  where oi.order_id = new.id;

  if v_all_items_covered then
    new.total_fcfa := (v_items_total + coalesce(new.delivery_fee_fcfa, 0))::integer;
    new.price_finalized := true;
  elsif old.price_finalized = false and new.price_finalized = false then
    new.total_fcfa := (v_items_total + coalesce(new.delivery_fee_fcfa, 0))::integer;
  end if;

  return new;
end;
$function$;

comment on function public.consume_cyber_service_quota(text, bigint, text) is
  'Consumes quota only from a real active subscription. No plan, excluded service or exhausted quota means ordinary paid pricing for order lines.';
comment on function public.enforce_cyber_order_item_quota() is
  'Sets order item price to zero only when a real active subscription covers the service and quota is available; otherwise keeps normal price.';
comment on function public.apply_cyber_subscription_covered_order_total() is
  'Recalculates mixed orders from actual item prices and keeps delivery fees payable even when all service items are covered.';
