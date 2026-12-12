-- CYBER: accès distinct et isolé pour les agences officielles
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('client','admin','collaborator','agency'));
alter table public.cyber_official_locations
  add column if not exists auth_user_id uuid unique references auth.users(id) on delete set null;
alter table public.cyber_work_assignments
  add column if not exists official_location_id uuid references public.cyber_official_locations(id) on delete set null;
create index if not exists cyber_assignments_official_location_idx
  on public.cyber_work_assignments(official_location_id,created_at desc);
drop policy if exists cyber_official_locations_self_read on public.cyber_official_locations;
create policy cyber_official_locations_self_read on public.cyber_official_locations
  for select to authenticated
  using (auth_user_id=(select auth.uid()) and active=true);
drop policy if exists cyber_assignments_agency_self_read on public.cyber_work_assignments;
create policy cyber_assignments_agency_self_read on public.cyber_work_assignments
  for select to authenticated
  using (official_location_id in (
    select l.id from public.cyber_official_locations l
    where l.auth_user_id=(select auth.uid()) and l.active=true
  ));
grant select on public.cyber_official_locations,public.cyber_work_assignments to authenticated;
