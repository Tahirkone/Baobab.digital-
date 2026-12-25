-- CYBER: espace collaborateur sécurisé
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('client','admin','collaborator'));
alter table public.cyber_collaborators add column if not exists auth_user_id uuid unique references auth.users(id) on delete set null;
create table if not exists public.cyber_collaborator_messages (
 id uuid primary key default gen_random_uuid(),
 collaborator_id uuid not null references public.cyber_collaborators(id) on delete cascade,
 sender_user_id uuid not null references auth.users(id) on delete restrict,
 body text not null check (char_length(trim(body)) between 1 and 5000),
 created_at timestamptz not null default now(), read_at timestamptz
);
create index if not exists cyber_collab_messages_thread_idx on public.cyber_collaborator_messages(collaborator_id,created_at);
alter table public.cyber_collaborator_messages enable row level security;
drop policy if exists cyber_collab_messages_admin_all on public.cyber_collaborator_messages;
create policy cyber_collab_messages_admin_all on public.cyber_collaborator_messages for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists cyber_collaborators_self_read on public.cyber_collaborators;
create policy cyber_collaborators_self_read on public.cyber_collaborators for select to authenticated using (auth_user_id=(select auth.uid()) and active=true);
drop policy if exists cyber_assignments_self_read on public.cyber_work_assignments;
create policy cyber_assignments_self_read on public.cyber_work_assignments for select to authenticated using (collaborator_id in (select c.id from public.cyber_collaborators c where c.auth_user_id=(select auth.uid()) and c.active=true));
drop policy if exists cyber_collab_messages_self_read on public.cyber_collaborator_messages;
create policy cyber_collab_messages_self_read on public.cyber_collaborator_messages for select to authenticated using (collaborator_id in (select c.id from public.cyber_collaborators c where c.auth_user_id=(select auth.uid()) and c.active=true));
drop policy if exists cyber_collab_messages_self_insert on public.cyber_collaborator_messages;
create policy cyber_collab_messages_self_insert on public.cyber_collaborator_messages for insert to authenticated with check (sender_user_id=(select auth.uid()) and collaborator_id in (select c.id from public.cyber_collaborators c where c.auth_user_id=(select auth.uid()) and c.active=true));
grant select on public.cyber_collaborators,public.cyber_work_assignments,public.cyber_collaborator_messages to authenticated;
grant insert on public.cyber_collaborator_messages to authenticated;
