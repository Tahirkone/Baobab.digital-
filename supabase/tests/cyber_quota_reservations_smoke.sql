-- Smoke tests for reservation/commit/release quota accounting. Disposable CI database only.
insert into public.profiles(id,role) values ('11111111-1111-4111-8111-111111111111','client')
on conflict (id) do nothing;
insert into public.cyber_subscription_plans(code,name,price_fcfa,duration_days,active,published)
values ('gratuit','GRATUIT',0,null,true,true)
on conflict (code) do update set active=true,published=true;
insert into public.cyber_subscription_services(code,name,unit_label,active)
values ('pdf_merge','Fusion PDF','fichier',true)
on conflict (code) do update set active=true;
insert into public.cyber_plan_entitlements(plan_id,service_id,quota,max_units_per_action,enabled)
select p.id,s.id,3,3,true from public.cyber_subscription_plans p,public.cyber_subscription_services s
where p.code='gratuit' and s.code='pdf_merge'
on conflict (plan_id,service_id) do update set quota=3,max_units_per_action=3,enabled=true;

insert into public.cyber_subscription_services(code,name,unit_label,active)
values ('pdf_page_numbers','Numérotation PDF','page',true)
on conflict (code) do update set active=true;
insert into public.cyber_plan_entitlements(plan_id,service_id,quota,max_units_per_action,enabled)
select p.id,s.id,3,3,true from public.cyber_subscription_plans p,public.cyber_subscription_services s
where p.code='gratuit' and s.code='pdf_page_numbers'
on conflict (plan_id,service_id) do update set quota=3,max_units_per_action=3,enabled=true;

set role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
do $$
declare v_first record; v_second record; v_status text; v_count bigint;
begin
  select * into v_first from public.reserve_cyber_service_quota('pdf_merge',2,'test-success-001');
  if not v_first.allowed or v_first.reason <> 'reserved' then raise exception 'Expected reservation, got %',v_first.reason; end if;
  select * into v_second from public.reserve_cyber_service_quota('pdf_merge',2,'test-success-001');
  if not v_second.allowed or v_second.reservation_id <> v_first.reservation_id then raise exception 'Idempotency failed'; end if;
  select * into v_second from public.reserve_cyber_service_quota('pdf_merge',2,'test-over-quota-002');
  if v_second.allowed or v_second.reason <> 'quota_exceeded' then raise exception 'Over-quota reservation accepted'; end if;
  v_status := public.release_cyber_service_reservation(v_first.reservation_id);
  if v_status <> 'released' then raise exception 'Release failed: %',v_status; end if;
  v_status := public.release_cyber_service_reservation(v_first.reservation_id);
  if v_status <> 'already_released' then raise exception 'Release idempotency failed'; end if;
  select * into v_first from public.reserve_cyber_service_quota('pdf_merge',3,'test-success-003');
  if not v_first.allowed then raise exception 'Released quota not restored: %',v_first.reason; end if;
  v_status := public.commit_cyber_service_reservation(v_first.reservation_id);
  if v_status <> 'committed' then raise exception 'Commit failed: %',v_status; end if;
  v_status := public.commit_cyber_service_reservation(v_first.reservation_id);
  if v_status <> 'already_committed' then raise exception 'Commit idempotency failed'; end if;
  select coalesce(sum(units),0) into v_count from public.cyber_service_usage
    where client_id='11111111-1111-4111-8111-111111111111'
      and service_id=(select id from public.cyber_subscription_services where code='pdf_merge');
  if v_count <> 3 then raise exception 'Expected exactly 3 committed units, got %',v_count; end if;
  select * into v_second from public.reserve_cyber_service_quota('pdf_merge',1,'test-over-quota-004');
  if v_second.allowed or v_second.reason <> 'quota_exceeded' then raise exception 'Committed usage did not consume quota'; end if;
end;
$$;
reset role;

do $$
declare v_reservation record; v_status text; v_used bigint;
begin
  select * into v_reservation from public.reserve_cyber_service_quota('pdf_page_numbers',2,'test-page-numbering-001');
  if not v_reservation.allowed or v_reservation.reason <> 'reserved' then
    raise exception 'PDF page numbering quota reservation failed: %',v_reservation.reason;
  end if;
  v_status := public.commit_cyber_service_reservation(v_reservation.reservation_id);
  if v_status <> 'committed' then raise exception 'PDF page numbering quota commit failed: %',v_status; end if;
  select coalesce(sum(u.units),0) into v_used
  from public.cyber_service_usage u
  join public.cyber_subscription_services s on s.id=u.service_id
  where u.client_id='11111111-1111-4111-8111-111111111111' and s.code='pdf_page_numbers';
  if v_used <> 2 then raise exception 'Expected 2 numbered pages to consume quota, got %',v_used; end if;
  select * into v_reservation from public.reserve_cyber_service_quota('pdf_page_numbers',2,'test-page-numbering-over-quota-002');
  if v_reservation.allowed or v_reservation.reason <> 'quota_exceeded' then
    raise exception 'PDF page numbering over-quota request was accepted';
  end if;
end;
$$;


insert into public.cyber_subscription_services(code,name,unit_label,active)
values ('pdf_optimize','Optimiser un PDF','page',true)
on conflict (code) do update set active=true;
insert into public.cyber_plan_entitlements(plan_id,service_id,quota,max_units_per_action,enabled)
select p.id,s.id,3,3,true from public.cyber_subscription_plans p,public.cyber_subscription_services s
where p.code='gratuit' and s.code='pdf_optimize'
on conflict (plan_id,service_id) do update set quota=3,max_units_per_action=3,enabled=true;

set role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
do $$
declare v_reservation record; v_status text; v_used bigint;
begin
  select * into v_reservation from public.reserve_cyber_service_quota('pdf_optimize',2,'test-pdf-optimize-001');
  if not v_reservation.allowed or v_reservation.reason <> 'reserved' then
    raise exception 'PDF compression quota reservation failed: %',v_reservation.reason;
  end if;
  v_status := public.commit_cyber_service_reservation(v_reservation.reservation_id);
  if v_status <> 'committed' then raise exception 'PDF compression quota commit failed: %',v_status; end if;
  select coalesce(sum(u.units),0) into v_used
  from public.cyber_service_usage u
  join public.cyber_subscription_services s on s.id=u.service_id
  where u.client_id='11111111-1111-4111-8111-111111111111' and s.code='pdf_optimize';
  if v_used <> 2 then raise exception 'Expected 2 compressed pages to consume quota, got %',v_used; end if;
  select * into v_reservation from public.reserve_cyber_service_quota('pdf_optimize',2,'test-pdf-optimize-over-quota-002');
  if v_reservation.allowed or v_reservation.reason <> 'quota_exceeded' then
    raise exception 'PDF compression over-quota request was accepted';
  end if;
end;
$$;
reset role;

select 'CYBER quota reservation smoke tests passed' as result;
