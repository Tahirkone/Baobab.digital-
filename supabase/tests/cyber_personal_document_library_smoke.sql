-- Smoke tests for the CYBER personal document library migration.
begin;
do $$
begin
  if to_regclass('public.cyber_personal_documents') is null then
    raise exception 'cyber_personal_documents table missing';
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname='public' and tablename='cyber_personal_documents'
      and policyname='cyber_personal_documents_read'
  ) then raise exception 'document read policy missing'; end if;
  if not exists (
    select 1 from pg_policies
    where schemaname='storage' and tablename='objects'
      and policyname='cyber_personal_documents_storage_read'
  ) then raise exception 'private storage read policy missing'; end if;
  if not exists (
    select 1 from pg_indexes
    where schemaname='public' and indexname='cyber_personal_documents_owner_created_idx'
  ) then raise exception 'owner index missing'; end if;
  if has_table_privilege('authenticated','public.cyber_personal_documents','UPDATE') then
    raise exception 'clients must not be able to update immutable document ownership or storage metadata';
  end if;
  if not exists (
    select 1 from pg_trigger
    where tgname = 'cyber_library_after_deliverable_insert'
      and not tgisinternal
  ) then raise exception 'automatic library trigger for delivered files missing'; end if;
  if not exists (
    select 1 from pg_trigger
    where tgname = 'cyber_library_after_payment_confirmation'
      and not tgisinternal
  ) then raise exception 'automatic library trigger for confirmed payments missing'; end if;
  if has_function_privilege('authenticated','public.cyber_sync_paid_deliverables_to_library(uuid)','EXECUTE') then
    raise exception 'clients must not execute the internal library sync function';
  end if;
  if not exists (
    select 1 from pg_proc
    where oid = 'public.cyber_sync_paid_deliverables_to_library(uuid)'::regprocedure
      and prosecdef
  ) then raise exception 'internal library sync must run with controlled trigger privileges'; end if;
end $$;
rollback;
