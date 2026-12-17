-- Enforce subscription quotas for client orders that use the CV and letter services.
-- Existing free access is preserved with unlimited CV/letter entitlements.
-- Paid plans remain blocked for these services until an admin configures their entitlements.

create table if not exists public.cyber_order_service_quota_map (
  service_id integer primary key references public.services(id) on delete cascade,
  quota_service_code text not null references public.cyber_subscription_services(code),
  created_at timestamptz not null default now()
);

alter table public.cyber_order_service_quota_map enable row level security;

insert into public.cyber_order_service_quota_map(service_id, quota_service_code)
values
  (5, 'cv_creation'),
  (6, 'letter_creation'),
  (7, 'letter_creation')
on conflict (service_id) do update
set quota_service_code = excluded.quota_service_code;

insert into public.cyber_plan_entitlements(plan_id, service_id, quota, max_units_per_action, enabled)
select p.id, s.id, null, null, true
from public.cyber_subscription_plans p
join public.cyber_subscription_services s
  on s.code in ('cv_creation', 'letter_creation')
where p.code = 'gratuit'
on conflict (plan_id, service_id) do update
set quota = excluded.quota,
    max_units_per_action = excluded.max_units_per_action,
    enabled = true;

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

  if not coalesce(v_result.allowed, false) then
    if v_result.reason = 'quota_exceeded' then
      raise exception 'Votre quota pour ce service est épuisé. Choisissez une formule adaptée ou réessayez à la prochaine période.';
    elsif v_result.reason = 'action_limit_reached' then
      raise exception 'La quantité demandée dépasse la limite autorisée pour une commande.';
    elsif v_result.reason = 'not_included_in_plan' then
      raise exception 'Ce service n’est pas inclus dans votre formule actuelle.';
    elsif v_result.reason = 'no_active_plan' then
      raise exception 'Aucune formule active ne permet cette commande. Contactez CYBER.';
    else
      raise exception 'Impossible de vérifier votre quota (%). Contactez CYBER.', coalesce(v_result.reason, 'erreur inconnue');
    end if;
  end if;

  return new;
end;
$function$;

drop trigger if exists trg_cyber_order_item_quota on public.order_items;
create trigger trg_cyber_order_item_quota
before insert on public.order_items
for each row execute function public.enforce_cyber_order_item_quota();

revoke all on function public.enforce_cyber_order_item_quota() from public, anon, authenticated;
