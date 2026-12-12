-- CYBER GESTION : archivage réversible des clients, rapports agrégés et journal d'audit.
alter table public.profiles
  add column if not exists archived_at timestamptz;

create index if not exists profiles_client_active_idx
  on public.profiles (created_at desc)
  where role = 'client' and archived_at is null;

create index if not exists profiles_client_archived_idx
  on public.profiles (archived_at desc)
  where role = 'client' and archived_at is not null;

create or replace function public.prevent_profile_role_escalation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if new.role is distinct from old.role then
      raise exception 'Vous ne pouvez pas modifier votre rôle.'
        using errcode = '42501';
    end if;
    if new.archived_at is distinct from old.archived_at then
      raise exception 'Vous ne pouvez pas modifier l’archivage de votre compte.'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.cyber_admin_summary(p_from date default null, p_to date default null)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'orders_total', (
      select count(*)::integer from public.orders o
      where (p_from is null or o.created_at >= p_from::timestamptz)
        and (p_to is null or o.created_at < (p_to + 1)::timestamptz)
    ),
    'orders_open', (
      select count(*)::integer from public.orders o
      where o.status not in ('terminee','annulee')
        and (p_from is null or o.created_at >= p_from::timestamptz)
        and (p_to is null or o.created_at < (p_to + 1)::timestamptz)
    ),
    'orders_completed', (
      select count(*)::integer from public.orders o
      where o.status = 'terminee'
        and (p_from is null or o.created_at >= p_from::timestamptz)
        and (p_to is null or o.created_at < (p_to + 1)::timestamptz)
    ),
    'orders_cancelled', (
      select count(*)::integer from public.orders o
      where o.status = 'annulee'
        and (p_from is null or o.created_at >= p_from::timestamptz)
        and (p_to is null or o.created_at < (p_to + 1)::timestamptz)
    ),
    'revenue_confirmed_fcfa', (
      select coalesce(sum(p.amount_fcfa),0)::bigint from public.payments p
      where p.status = 'confirme'
        and (p_from is null or coalesce(p.confirmed_at,p.created_at) >= p_from::timestamptz)
        and (p_to is null or coalesce(p.confirmed_at,p.created_at) < (p_to + 1)::timestamptz)
    ),
    'expenses_fcfa', (
      select coalesce(sum(e.amount_fcfa),0)::bigint from public.expenses e
      where (p_from is null or e.expense_date >= p_from)
        and (p_to is null or e.expense_date <= p_to)
    ),
    'payments_pending', (
      select count(*)::integer from public.payments p
      where p.status = 'non_confirme'
        and (p_from is null or p.created_at >= p_from::timestamptz)
        and (p_to is null or p.created_at < (p_to + 1)::timestamptz)
    ),
    'clients_active', (
      select count(*)::integer from public.profiles p
      where p.role = 'client' and p.archived_at is null
        and (p_from is null or p.created_at >= p_from::timestamptz)
        and (p_to is null or p.created_at < (p_to + 1)::timestamptz)
    ),
    'clients_archived', (
      select count(*)::integer from public.profiles p
      where p.role = 'client' and p.archived_at is not null
        and (p_from is null or p.archived_at >= p_from::timestamptz)
        and (p_to is null or p.archived_at < (p_to + 1)::timestamptz)
    ),
    'missions_submitted', (
      select count(*)::integer from public.cyber_work_assignments a
      where a.status = 'submitted'
        and (p_from is null or a.created_at >= p_from::timestamptz)
        and (p_to is null or a.created_at < (p_to + 1)::timestamptz)
    ),
    'missions_approved', (
      select count(*)::integer from public.cyber_work_assignments a
      where a.status = 'approved'
        and (p_from is null or a.created_at >= p_from::timestamptz)
        and (p_to is null or a.created_at < (p_to + 1)::timestamptz)
    ),
    'complaints_open', (
      select count(*)::integer from public.cyber_complaints c
      where c.status not in ('resolved','closed')
        and (p_from is null or c.created_at >= p_from::timestamptz)
        and (p_to is null or c.created_at < (p_to + 1)::timestamptz)
    ),
    'incidents_open', (
      select count(*)::integer from public.cyber_incidents i
      where i.status not in ('resolved','closed')
        and (p_from is null or i.created_at >= p_from::timestamptz)
        and (p_to is null or i.created_at < (p_to + 1)::timestamptz)
    ),
    'audit_events', (
      select count(*)::integer from public.cyber_audit_logs a
      where (p_from is null or a.created_at >= p_from::timestamptz)
        and (p_to is null or a.created_at < (p_to + 1)::timestamptz)
    )
  );
$$;

revoke all on function public.cyber_admin_summary(date,date) from public, anon;
grant execute on function public.cyber_admin_summary(date,date) to authenticated;

-- Journal d'audit : noms des champs modifiés uniquement, jamais les valeurs personnelles ou financières.
create or replace function public.cyber_audit_sensitive_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_old jsonb := case when TG_OP in ('UPDATE','DELETE') then to_jsonb(OLD) else '{}'::jsonb end;
  v_new jsonb := case when TG_OP in ('INSERT','UPDATE') then to_jsonb(NEW) else '{}'::jsonb end;
  v_fields jsonb;
  v_entity_id text;
  v_request_role text;
begin
  if TG_OP = 'INSERT' then
    select coalesce(jsonb_agg(k order by k), '[]'::jsonb)
      into v_fields
      from jsonb_object_keys(v_new) as x(k)
     where k not in ('created_at','updated_at');
  elsif TG_OP = 'UPDATE' then
    select coalesce(jsonb_agg(n.key order by n.key), '[]'::jsonb)
      into v_fields
      from jsonb_each(v_new) as n(key,value)
     where v_old -> n.key is distinct from n.value
       and n.key not in ('updated_at');
    if v_fields = '[]'::jsonb then return NEW; end if;
  else
    select coalesce(jsonb_agg(k order by k), '[]'::jsonb)
      into v_fields
      from jsonb_object_keys(v_old) as x(k)
     where k not in ('created_at','updated_at');
  end if;

  v_entity_id := coalesce(v_new ->> 'id', v_old ->> 'id', v_new ->> 'number', v_old ->> 'number');
  v_request_role := coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'database');

  insert into public.cyber_audit_logs(actor_id, action, entity_type, entity_id, details)
  values (
    auth.uid(),
    lower(TG_OP),
    TG_TABLE_NAME,
    v_entity_id,
    jsonb_build_object('changed_fields', v_fields, 'request_role', v_request_role)
  );

  if TG_OP = 'DELETE' then return OLD; end if;
  return NEW;
end;
$$;

revoke all on function public.cyber_audit_sensitive_change() from public, anon, authenticated;

do $$
declare
  t text;
  tracked_tables text[] := array[
    'orders','payments','order_items','order_files','profiles','services','promotions',
    'expenses','expense_approval_requests','wallet_entries','wallet_withdrawal_requests',
    'cyber_collaborators','cyber_official_locations','cyber_partners','cyber_suppliers',
    'cyber_work_assignments','cyber_complaints','cyber_incidents','cyber_goals',
    'cyber_campaigns','cyber_collaborator_messages','messages','app_settings','news','ads'
  ];
begin
  foreach t in array tracked_tables loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists cyber_audit_sensitive_change on public.%I', t);
      execute format(
        'create trigger cyber_audit_sensitive_change after insert or update or delete on public.%I for each row execute function public.cyber_audit_sensitive_change()',
        t
      );
    end if;
  end loop;
end;
$$;

comment on function public.cyber_audit_sensitive_change() is
'Internal audit trigger. Stores actor, table, record identifier and changed column names only; never stores row contents.';
