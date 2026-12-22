-- Automatically fan out a notification after a new NEXO release is published.
create table if not exists public.app_release_events (
  version text primary key,
  platform text not null default 'android',
  release_url text,
  created_at timestamptz not null default now()
);
alter table public.app_release_events enable row level security;
revoke all on public.app_release_events from public, anon, authenticated;
grant all on public.app_release_events to service_role;

create or replace function public.notify_clients_of_app_release()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  insert into public.notifications (user_id, type, title, body, created_at)
  select p.id, 'app_update', 'NEXO : nouvelle mise à jour disponible',
    'La version ' || new.version || ' de NEXO est disponible. Ouvrez NEXO puis choisissez « Mise à jour de l’application » pour l’installer.',
    now()
  from public.profiles p where p.role = 'client';
  return new;
end;
$$;

drop trigger if exists notify_clients_after_app_release on public.app_release_events;
create trigger notify_clients_after_app_release after insert on public.app_release_events
for each row execute function public.notify_clients_of_app_release();
