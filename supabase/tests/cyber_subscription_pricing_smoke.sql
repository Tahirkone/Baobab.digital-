-- Regression tests for consistent CYBER subscription pricing.
-- Runs only in the disposable PostgreSQL CI database.
insert into public.profiles(id, role) values
  ('11111111-1111-4111-8111-111111111111', 'client'),
  ('22222222-2222-4222-8222-222222222222', 'client'),
  ('33333333-3333-4333-8333-333333333333', 'client'),
  ('44444444-4444-4444-8444-444444444444', 'client'),
  ('55555555-5555-4555-8555-555555555555', 'admin')
on conflict (id) do nothing;

insert into public.services(id, name, kind, active, indicative_price_fcfa) values
  (77, 'Produit test', 'produit', true, 3000)
on conflict (id) do update set active = true;

update public.cyber_subscription_plans
set active = true, published = true, price_fcfa = 1000, duration_days = 30
where code = 'basic';

insert into public.cyber_plan_entitlements(plan_id, service_id, quota, max_units_per_action, enabled)
select p.id, s.id, 1, 1, true
from public.cyber_subscription_plans p
join public.cyber_subscription_services s on s.code = 'cv_creation'
where p.code = 'basic'
on conflict (plan_id, service_id) do update
set quota = 1, max_units_per_action = 1, enabled = true;

insert into public.cyber_subscriptions(client_id, plan_id, status, price_paid_fcfa, starts_at, ends_at)
select v.client_id, p.id, 'active', 1000, now() - interval '1 day', now() + interval '29 days'
from (values
  ('11111111-1111-4111-8111-111111111111'::uuid),
  ('33333333-3333-4333-8333-333333333333'::uuid),
  ('44444444-4444-4444-8444-444444444444'::uuid)
) as v(client_id)
cross join public.cyber_subscription_plans p
where p.code = 'basic';

-- Hiding a plan from new sales must not cancel benefits already purchased.
update public.cyber_subscription_plans set published = false where code = 'basic';

-- Even an individual override cannot make a CV free without an active subscription.
insert into public.cyber_client_service_overrides(client_id, service_id, quota, max_units_per_action, enabled, reason)
select '22222222-2222-4222-8222-222222222222'::uuid, s.id, 5, 1, true, 'Regression test'
from public.cyber_subscription_services s
where s.code = 'cv_creation';

-- The technical no-subscription plan must not include free CVs or letters.
do $$
begin
  if exists (
    select 1
    from public.cyber_plan_entitlements e
    join public.cyber_subscription_plans p on p.id = e.plan_id
    join public.cyber_subscription_services s on s.id = e.service_id
    where p.code = 'gratuit'
      and s.code in ('cv_creation', 'letter_creation')
      and e.enabled = true
  ) then
    raise exception 'The no-subscription plan still grants free CV/letter services';
  end if;
end;
$$;

-- Internal trigger/consumption functions must not be exposed as direct RPCs.
do $privilege_test$
begin
  if has_function_privilege('anon', 'public.apply_cyber_subscription_covered_order_total()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.apply_cyber_subscription_covered_order_total()', 'EXECUTE') then
    raise exception 'Internal order-total trigger function is directly executable by API roles';
  end if;
  if has_function_privilege('anon', 'public.consume_cyber_service_quota(text,bigint,text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.consume_cyber_service_quota(text,bigint,text)', 'EXECUTE') then
    raise exception 'Internal quota-consumption function is directly executable by API roles';
  end if;
  if not has_function_privilege('authenticated', 'public.cancel_order(uuid,text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.cancel_order(uuid,text)', 'EXECUTE') then
    raise exception 'Client cancellation RPC privileges are incorrect';
  end if;
  if has_function_privilege('anon', 'public.guard_cyber_order_cancellation_payment()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.guard_cyber_order_cancellation_payment()', 'EXECUTE')
     or has_function_privilege('anon', 'public.guard_cyber_payment_order_state()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.guard_cyber_payment_order_state()', 'EXECUTE')
     or has_function_privilege('anon', 'public.restore_cyber_quota_on_order_cancellation()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.restore_cyber_quota_on_order_cancellation()', 'EXECUTE') then
    raise exception 'Internal cancellation/payment trigger functions are directly executable by API roles';
  end if;
end;
$privilege_test$;

-- Client 1: active subscription covers one CV; only delivery remains payable.
set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);
insert into public.orders(id, client_id, total_fcfa, delivery_fee_fcfa)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-4111-8111-111111111111', 0, 500);
insert into public.order_items(order_id, service_id, name_snapshot, unit_price_fcfa, quantity)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 5, 'CV professionnel', 5000, 1);
update public.orders set total_fcfa = 5000 where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

do $$
begin
  if (select unit_price_fcfa from public.order_items where order_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') <> 0 then
    raise exception 'Covered CV line was not made free';
  end if;
  if (select total_fcfa from public.orders where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') <> 500 then
    raise exception 'Covered CV order must retain the 500 FCFA delivery fee';
  end if;
  if (select price_finalized from public.orders where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') is distinct from true then
    raise exception 'Covered order should be finalized automatically';
  end if;
end;
$$;

-- The same client has exhausted the quota: the next CV remains payable normally.
insert into public.orders(id, client_id, total_fcfa, delivery_fee_fcfa)
values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '11111111-1111-4111-8111-111111111111', 0, 0);
insert into public.order_items(order_id, service_id, name_snapshot, unit_price_fcfa, quantity)
values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 5, 'CV professionnel', 5000, 1);
update public.orders set total_fcfa = 5000 where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

do $$
begin
  if (select unit_price_fcfa from public.order_items where order_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb') <> 5000 then
    raise exception 'CV after quota exhaustion must retain its normal price';
  end if;
  if (select total_fcfa from public.orders where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb') <> 5000 then
    raise exception 'CV after quota exhaustion must remain payable';
  end if;
end;
$$;
reset role;

-- Client 2: no subscription, but an individual override exists; CV remains payable.
set role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', false);
insert into public.orders(id, client_id, total_fcfa, delivery_fee_fcfa)
values ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', '22222222-2222-4222-8222-222222222222', 0, 0);
insert into public.order_items(order_id, service_id, name_snapshot, unit_price_fcfa, quantity)
values ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 5, 'CV professionnel', 5000, 1);
update public.orders set total_fcfa = 5000 where id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

do $$
begin
  if (select unit_price_fcfa from public.order_items where order_id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc') <> 5000 then
    raise exception 'No-subscription client must not receive a free CV from an override';
  end if;
end;
$$;
reset role;

-- Client 3: covered CV + ordinary product must produce a mixed total.
set role authenticated;
select set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', false);
insert into public.orders(id, client_id, total_fcfa, delivery_fee_fcfa)
values ('77777777-7777-4777-8777-777777777777', '33333333-3333-4333-8333-333333333333', 0, 500);
insert into public.order_items(order_id, service_id, name_snapshot, unit_price_fcfa, quantity)
values
  ('77777777-7777-4777-8777-777777777777', 5, 'CV professionnel', 5000, 1),
  ('77777777-7777-4777-8777-777777777777', 77, 'Produit test', 3000, 1);
update public.orders set total_fcfa = 8000 where id = '77777777-7777-4777-8777-777777777777';

do $$
begin
  if (select unit_price_fcfa from public.order_items where order_id = '77777777-7777-4777-8777-777777777777' and service_id = 5) <> 0 then
    raise exception 'Covered CV in a mixed order must be free';
  end if;
  if (select unit_price_fcfa from public.order_items where order_id = '77777777-7777-4777-8777-777777777777' and service_id = 77) <> 3000 then
    raise exception 'Non-covered product in a mixed order must retain its price';
  end if;
  if (select total_fcfa from public.orders where id = '77777777-7777-4777-8777-777777777777') <> 3500 then
    raise exception 'Mixed order total must equal product price plus delivery fee';
  end if;
  if (select price_finalized from public.orders where id = '77777777-7777-4777-8777-777777777777') is distinct from false then
    raise exception 'Mixed order must await admin final price confirmation';
  end if;
end;
$$;
reset role;

-- An active plan that does not include letters must leave them normally payable.
set role authenticated;
select set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', false);
insert into public.orders(id, client_id, total_fcfa, delivery_fee_fcfa)
values ('88888888-8888-4888-8888-888888888888', '33333333-3333-4333-8333-333333333333', 0, 0);
insert into public.order_items(order_id, service_id, name_snapshot, unit_price_fcfa, quantity)
values ('88888888-8888-4888-8888-888888888888', 6, 'Lettre de motivation', 2000, 1);
update public.orders set total_fcfa = 2000 where id = '88888888-8888-4888-8888-888888888888';

do $letter_test$
begin
  if (select unit_price_fcfa from public.order_items where order_id = '88888888-8888-4888-8888-888888888888') <> 2000 then
    raise exception 'A service excluded from the active plan must retain its normal price';
  end if;
end;
$letter_test$;
reset role;

-- Client 4: an unpaid order cancellation restores quota and keeps its audit row.
set role authenticated;
select set_config('request.jwt.claim.sub', '44444444-4444-4444-8444-444444444444', false);
insert into public.orders(id, client_id, total_fcfa, delivery_fee_fcfa)
values ('99999999-9999-4999-8999-999999999999', '44444444-4444-4444-8444-444444444444', 0, 0);
insert into public.order_items(order_id, service_id, name_snapshot, unit_price_fcfa, quantity)
values
  ('99999999-9999-4999-8999-999999999999', 5, 'CV professionnel', 5000, 1),
  ('99999999-9999-4999-8999-999999999999', 77, 'Produit test', 5000, 1);
update public.orders set total_fcfa = 5000, price_finalized = true
where id = '99999999-9999-4999-8999-999999999999';
select public.cancel_order('99999999-9999-4999-8999-999999999999', 'Annulation de test');

do $cancel_quota$
begin
  if (select reversed_at from public.cyber_service_usage where reference_id = '99999999-9999-4999-8999-999999999999:5') is null then
    raise exception 'Cancelled unpaid order must mark its quota usage as reversed';
  end if;
end;
$cancel_quota$;

-- A cancelled order must reject a late payment.
reset role;
do $late_payment$
declare
  v_blocked boolean := false;
begin
  begin
    insert into public.payments(order_id, amount_fcfa, status, method)
    values ('99999999-9999-4999-8999-999999999999', 5000, 'non_confirme', 'mobile_money');
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'A payment must not be created after order cancellation';
  end if;
  if exists (select 1 from public.payments where order_id = '99999999-9999-4999-8999-999999999999') then
    raise exception 'Rejected late payment must not leave a payment row';
  end if;
end;
$late_payment$;
set role authenticated;

do $reservation_after_cancel$
declare
  v_reservation_id uuid;
  v_allowed boolean;
begin
  select reservation_id, allowed
    into v_reservation_id, v_allowed
    from public.reserve_cyber_service_quota('cv_creation', 1, 'quota-after-cancel-test');
  if not coalesce(v_allowed, false) or v_reservation_id is null then
    raise exception 'Reservation must see the quota restored after cancellation';
  end if;
  if public.release_cyber_service_reservation(v_reservation_id) <> 'released' then
    raise exception 'Temporary test reservation should be released cleanly';
  end if;
end;
$reservation_after_cancel$;

insert into public.orders(id, client_id, total_fcfa, delivery_fee_fcfa)
values ('abababab-abab-4bab-8bab-abababababab', '44444444-4444-4444-8444-444444444444', 0, 0);
insert into public.order_items(order_id, service_id, name_snapshot, unit_price_fcfa, quantity)
values
  ('abababab-abab-4bab-8bab-abababababab', 5, 'CV professionnel', 5000, 1),
  ('abababab-abab-4bab-8bab-abababababab', 77, 'Produit test', 5000, 1);
update public.orders set total_fcfa = 5000, price_finalized = true
where id = 'abababab-abab-4bab-8bab-abababababab';
reset role;
insert into public.payments(order_id, amount_fcfa, status, method, provider, provider_ref)
values ('abababab-abab-4bab-8bab-abababababab', 5000, 'non_confirme', 'mobile_money', 'sebpay', 'session-test');
set role authenticated;

do $quota_reused$
begin
  if (select unit_price_fcfa from public.order_items where order_id = 'abababab-abab-4bab-8bab-abababababab' and service_id = 5) <> 0 then
    raise exception 'Quota must be available again after cancelling an unpaid order';
  end if;
  if (select count(*) from public.cyber_service_usage where client_id = '44444444-4444-4444-8444-444444444444') <> 2 then
    raise exception 'Original usage and the later usage must both remain in audit history';
  end if;
end;
$quota_reused$;

do $pending_cancel$
declare
  v_blocked boolean := false;
begin
  begin
    perform public.cancel_order('abababab-abab-4bab-8bab-abababababab', 'Annulation avec paiement en cours');
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'Client cancellation must be blocked while payment is pending';
  end if;

  v_blocked := false;
  begin
    update public.orders set status = 'annulee'
    where id = 'abababab-abab-4bab-8bab-abababababab';
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'Direct order cancellation must be blocked while payment is pending';
  end if;

  if (select status from public.orders where id = 'abababab-abab-4bab-8bab-abababababab') = 'annulee' then
    raise exception 'Order with pending payment must remain active';
  end if;
  if (select reversed_at from public.cyber_service_usage where reference_id = 'abababab-abab-4bab-8bab-abababababab:5') is not null then
    raise exception 'Quota must not be restored while payment is pending';
  end if;
end;
$pending_cancel$;

-- Once the provider confirms payment, cancellation must remain blocked as well.
reset role;
select set_config('request.jwt.claim.sub', '55555555-5555-4555-8555-555555555555', false);
update public.payments set status = 'confirme', confirmed_at = now()
where order_id = 'abababab-abab-4bab-8bab-abababababab';
select set_config('request.jwt.claim.sub', '44444444-4444-4444-8444-444444444444', false);
set role authenticated;

do $confirmed_cancel$
declare
  v_blocked boolean := false;
begin
  begin
    perform public.cancel_order('abababab-abab-4bab-8bab-abababababab', 'Annulation après paiement');
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'Client cancellation must be blocked after payment confirmation';
  end if;
  if (select status from public.orders where id = 'abababab-abab-4bab-8bab-abababababab') = 'annulee' then
    raise exception 'Paid order must remain active';
  end if;
  if (select reversed_at from public.cyber_service_usage where reference_id = 'abababab-abab-4bab-8bab-abababababab:5') is not null then
    raise exception 'Quota must not be restored after payment confirmation';
  end if;
end;
$confirmed_cancel$;
reset role;

select 'CYBER subscription pricing regression tests passed' as result;
