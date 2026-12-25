create table if not exists public.cyber_official_location_messages (
  id uuid primary key default gen_random_uuid(),
  official_location_id uuid not null references public.cyber_official_locations(id) on delete cascade,
  sender_user_id uuid not null references auth.users(id) on delete restrict,
  body text not null check (char_length(trim(body)) between 1 and 4000),
  created_at timestamptz not null default now()
);

create index if not exists cyber_official_location_messages_location_created_idx
  on public.cyber_official_location_messages(official_location_id, created_at);

alter table public.cyber_official_location_messages enable row level security;

drop policy if exists cyber_official_location_messages_admin_all on public.cyber_official_location_messages;
create policy cyber_official_location_messages_admin_all
  on public.cyber_official_location_messages for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

drop policy if exists cyber_official_location_messages_agency_read on public.cyber_official_location_messages;
create policy cyber_official_location_messages_agency_read
  on public.cyber_official_location_messages for select to authenticated
  using (official_location_id in (
    select l.id from public.cyber_official_locations l
    where l.auth_user_id = (select auth.uid()) and l.active = true
  ));

drop policy if exists cyber_official_location_messages_agency_insert on public.cyber_official_location_messages;
create policy cyber_official_location_messages_agency_insert
  on public.cyber_official_location_messages for insert to authenticated
  with check (
    sender_user_id = (select auth.uid())
    and official_location_id in (
      select l.id from public.cyber_official_locations l
      where l.auth_user_id = (select auth.uid()) and l.active = true
    )
  );

grant select, insert, update, delete on public.cyber_official_location_messages to authenticated;
