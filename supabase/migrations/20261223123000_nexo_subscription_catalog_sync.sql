-- Keep subscription entitlements aligned with the complete NEXO service catalogue.
-- Existing service rows are mirrored once, and future services are mirrored automatically.
create or replace function public.sync_nexo_subscription_service()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_unit text;
begin
  v_unit := case
    when lower(new.name) like '%cv%' then 'CV'
    when lower(new.name) like '%lettre%' then 'lettres'
    when lower(new.name) like '%exposé%' or lower(new.name) like '%rapport%' then 'exposés'
    when lower(new.name) like '%photo%' then 'photos'
    when lower(new.name) like '%page%' then 'pages'
    when lower(new.name) like '%document%' then 'documents'
    else 'utilisations'
  end;

  insert into public.cyber_subscription_services(code, name, description, unit_label, active)
  values (
    'nexo_catalog_' || new.id::text,
    new.name,
    nullif(new.short_description, ''),
    v_unit,
    true
  )
  on conflict (code) do update
    set name = excluded.name,
        description = excluded.description,
        unit_label = excluded.unit_label,
        updated_at = now();

  return new;
end;
$$;

drop trigger if exists sync_nexo_subscription_service_after_write on public.services;
create trigger sync_nexo_subscription_service_after_write
after insert or update of name, short_description on public.services
for each row execute function public.sync_nexo_subscription_service();

insert into public.cyber_subscription_services(code, name, description, unit_label, active)
select
  'nexo_catalog_' || s.id::text,
  s.name,
  nullif(s.short_description, ''),
  case
    when lower(s.name) like '%cv%' then 'CV'
    when lower(s.name) like '%lettre%' then 'lettres'
    when lower(s.name) like '%exposé%' or lower(s.name) like '%rapport%' then 'exposés'
    when lower(s.name) like '%photo%' then 'photos'
    when lower(s.name) like '%page%' then 'pages'
    when lower(s.name) like '%document%' then 'documents'
    else 'utilisations'
  end,
  true
from public.services s
on conflict (code) do update
  set name = excluded.name,
      description = excluded.description,
      unit_label = excluded.unit_label,
      updated_at = now();
