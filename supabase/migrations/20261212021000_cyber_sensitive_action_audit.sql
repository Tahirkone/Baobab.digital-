-- Journaliser automatiquement les modifications sensibles sans copier les données personnelles ou financières.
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
    if v_fields = '[]'::jsonb then
      return NEW;
    end if;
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
