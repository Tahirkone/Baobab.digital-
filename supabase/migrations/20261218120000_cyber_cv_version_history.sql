create table if not exists public.cyber_cv_versions (
  id uuid primary key default gen_random_uuid(),
  draft_id uuid not null references public.cyber_cv_drafts(id) on delete cascade,
  client_id uuid not null references public.profiles(id) on delete cascade,
  version_number integer not null check (version_number > 0),
  template text not null check (template in ('classic','modern','student','minimal','elegant','creative','executive','compact','sidebar','academic')),
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  created_at timestamptz not null default now(),
  unique (draft_id, version_number)
);

create index if not exists cyber_cv_versions_client_created_idx
  on public.cyber_cv_versions(client_id, created_at desc);
create index if not exists cyber_cv_versions_draft_number_idx
  on public.cyber_cv_versions(draft_id, version_number desc);

alter table public.cyber_cv_versions enable row level security;
drop policy if exists cyber_cv_versions_read_own_or_admin on public.cyber_cv_versions;
create policy cyber_cv_versions_read_own_or_admin
  on public.cyber_cv_versions for select to authenticated
  using (client_id = (select auth.uid()) or (select public.is_admin()));
grant select on public.cyber_cv_versions to authenticated;
revoke insert, update, delete on public.cyber_cv_versions from anon, authenticated;

create or replace function public.create_cyber_cv_version(p_draft_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_draft public.cyber_cv_drafts%rowtype;
  v_version_id uuid;
  v_next integer;
begin
  if v_uid is null or not exists (
    select 1 from public.profiles p where p.id = v_uid and p.role = 'client'
  ) then
    raise exception 'Connexion client requise.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_draft_id::text, 0));
  select * into v_draft
  from public.cyber_cv_drafts d
  where d.id = p_draft_id and d.client_id = v_uid;
  if not found then
    raise exception 'CV introuvable ou accès refusé.';
  end if;

  select coalesce(max(v.version_number), 0) + 1 into v_next
  from public.cyber_cv_versions v where v.draft_id = p_draft_id;

  insert into public.cyber_cv_versions(draft_id, client_id, version_number, template, data)
  values (v_draft.id, v_uid, v_next, v_draft.template, v_draft.data)
  returning id into v_version_id;

  return v_version_id;
end;
$$;

create or replace function public.restore_cyber_cv_version(p_version_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_version public.cyber_cv_versions%rowtype;
begin
  if v_uid is null or not exists (
    select 1 from public.profiles p where p.id = v_uid and p.role = 'client'
  ) then
    raise exception 'Connexion client requise.';
  end if;

  select * into v_version
  from public.cyber_cv_versions v
  where v.id = p_version_id and v.client_id = v_uid;
  if not found then
    raise exception 'Version introuvable ou accès refusé.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_version.draft_id::text, 0));
  update public.cyber_cv_drafts
  set template = v_version.template, data = v_version.data, updated_at = now()
  where id = v_version.draft_id and client_id = v_uid;
  if not found then
    raise exception 'CV introuvable ou accès refusé.';
  end if;

  return v_version.draft_id;
end;
$$;

revoke all on function public.create_cyber_cv_version(uuid) from public, anon;
revoke all on function public.restore_cyber_cv_version(uuid) from public, anon;
grant execute on function public.create_cyber_cv_version(uuid) to authenticated;
grant execute on function public.restore_cyber_cv_version(uuid) to authenticated;
