-- Smoke tests for secure document revision requests.
begin;
do $$
declare
  v_proc oid;
begin
  if to_regclass('public.cyber_document_revision_requests') is null then
    raise exception 'revision request table missing';
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname='public' and tablename='cyber_document_revision_requests'
      and policyname='cyber_document_revision_requests_read'
  ) then raise exception 'revision request owner/admin read policy missing'; end if;
  if not exists (
    select 1 from pg_policies
    where schemaname='public' and tablename='cyber_document_revision_requests'
      and policyname='cyber_document_revision_requests_admin_update'
  ) then raise exception 'revision request admin update policy missing'; end if;
  if has_table_privilege('authenticated','public.cyber_document_revision_requests','INSERT') then
    raise exception 'clients must create revision requests only through the validated RPC';
  end if;
  if has_table_privilege('authenticated','public.cyber_document_revision_requests','DELETE') then
    raise exception 'clients must not delete revision request records';
  end if;
  select p.oid into v_proc
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname='request_cyber_document_revision';
  if v_proc is null then raise exception 'revision request RPC missing'; end if;
  if not (select prosecdef from pg_proc where oid=v_proc) then
    raise exception 'revision request RPC must be SECURITY DEFINER';
  end if;
  if not exists (
    select 1 from pg_indexes
    where schemaname='public' and indexname='cyber_document_revision_requests_one_open_per_document'
  ) then raise exception 'one-open-request-per-document index missing'; end if;
end $$;
rollback;
