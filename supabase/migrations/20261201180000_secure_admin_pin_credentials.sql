create table if not exists public.admin_pin_credentials (
  user_id uuid primary key references auth.users(id) on delete cascade,
  salt text not null,
  pin_hash text not null,
  iterations integer not null default 310000 check (iterations between 100000 and 1000000),
  failed_attempts integer not null default 0 check (failed_attempts between 0 and 4),
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.admin_pin_credentials enable row level security;
revoke all on table public.admin_pin_credentials from anon, authenticated;
grant all on table public.admin_pin_credentials to service_role;