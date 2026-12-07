-- CYBER Web Push subscriptions for installed PWAs (Client and Gestion).
-- User endpoints are private to their owner. Server VAPID keys are service-role only.

create table if not exists public.web_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  app_id text not null check (app_id in ('client', 'gestion')),
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  expiration_time timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists web_push_subscriptions_user_app_idx
  on public.web_push_subscriptions (user_id, app_id);

alter table public.web_push_subscriptions enable row level security;
revoke all on table public.web_push_subscriptions from anon, authenticated;
grant select, insert, update, delete on table public.web_push_subscriptions to authenticated;
grant all on table public.web_push_subscriptions to service_role;

drop policy if exists web_push_subscriptions_select_own on public.web_push_subscriptions;
create policy web_push_subscriptions_select_own
  on public.web_push_subscriptions for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists web_push_subscriptions_insert_own on public.web_push_subscriptions;
create policy web_push_subscriptions_insert_own
  on public.web_push_subscriptions for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists web_push_subscriptions_update_own on public.web_push_subscriptions;
create policy web_push_subscriptions_update_own
  on public.web_push_subscriptions for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists web_push_subscriptions_delete_own on public.web_push_subscriptions;
create policy web_push_subscriptions_delete_own
  on public.web_push_subscriptions for delete to authenticated
  using (user_id = (select auth.uid()));

-- VAPID key pair is created lazily by the Edge Function and is never exposed
-- to anon/authenticated clients. Only the service role can read or write it.
create table if not exists public.web_push_server_keys (
  id smallint primary key check (id = 1),
  public_key text not null,
  private_key text not null,
  subject text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.web_push_server_keys enable row level security;
revoke all on table public.web_push_server_keys from public, anon, authenticated;
grant all on table public.web_push_server_keys to service_role;
