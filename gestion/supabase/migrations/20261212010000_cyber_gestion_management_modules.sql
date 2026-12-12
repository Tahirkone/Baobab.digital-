-- CYBER GESTION: modules de gestion (migration additive)
-- Déjà appliquée au projet Supabase Cyber le 12/12/2026.
alter table public.services add column if not exists category text not null default 'secretariat_documents';
alter table public.services drop constraint if exists services_category_check;
alter table public.services add constraint services_category_check
 check (category in ('secretariat_documents','graphic_communication','printing_reprography','it_assistance'));

create table if not exists public.cyber_collaborators (
 id uuid primary key default gen_random_uuid(), full_name text not null, phone text, email text,
 specialty text, access_level text not null default 'operator' check(access_level in ('operator','supervisor','finance_readonly')),
 active boolean not null default true, notes text, created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.cyber_partners (
 id uuid primary key default gen_random_uuid(), business_name text not null, contact_name text, phone text, email text,
 service_scope text, status text not null default 'active' check(status in ('active','paused','blocked')),
 is_official_branch boolean not null default false check(is_official_branch = false), notes text,
 created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create table if not exists public.cyber_official_locations (
 id uuid primary key default gen_random_uuid(), name text not null, address text not null, phone text,
 opening_hours text, active boolean not null default true, notes text,
 created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create table if not exists public.cyber_suppliers (
 id uuid primary key default gen_random_uuid(), name text not null, contact_name text, phone text, email text,
 supplied_items text, active boolean not null default true, notes text,
 created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create table if not exists public.cyber_work_assignments (
 id uuid primary key default gen_random_uuid(), order_id uuid references public.orders(id) on delete set null,
 collaborator_id uuid references public.cyber_collaborators(id) on delete set null,
 partner_id uuid references public.cyber_partners(id) on delete set null, task_title text not null, instructions text,
 status text not null default 'assigned' check(status in ('assigned','in_progress','submitted','approved','rejected','cancelled')),
 due_at timestamptz, assigned_by uuid references auth.users(id) on delete set null,
 approved_by uuid references auth.users(id) on delete set null, approved_at timestamptz,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check(num_nonnulls(collaborator_id,partner_id)=1)
);
create table if not exists public.cyber_complaints (
 id uuid primary key default gen_random_uuid(), order_id uuid references public.orders(id) on delete set null,
 client_id uuid references public.profiles(id) on delete set null, subject text not null, details text not null,
 priority text not null default 'normal' check(priority in ('low','normal','high','urgent')),
 status text not null default 'open' check(status in ('open','investigating','resolved','closed')),
 resolution text, assigned_to uuid references public.cyber_collaborators(id) on delete set null,
 created_by uuid references auth.users(id) on delete set null, resolved_by uuid references auth.users(id) on delete set null,
 resolved_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.cyber_incidents (
 id uuid primary key default gen_random_uuid(), title text not null, details text not null,
 severity text not null default 'medium' check(severity in ('low','medium','high','critical')),
 status text not null default 'open' check(status in ('open','investigating','resolved','closed')),
 impact text, corrective_action text, reported_by uuid references auth.users(id) on delete set null,
 resolved_by uuid references auth.users(id) on delete set null, resolved_at timestamptz,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.cyber_goals (
 id uuid primary key default gen_random_uuid(), title text not null, description text, metric text not null,
 target_value numeric not null, current_value numeric not null default 0, unit text not null default 'FCFA',
 starts_on date, ends_on date, status text not null default 'active' check(status in ('active','achieved','paused','cancelled')),
 created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create table if not exists public.cyber_campaigns (
 id uuid primary key default gen_random_uuid(), title text not null, channel text not null default 'multi', message text,
 starts_at timestamptz, ends_at timestamptz, budget_fcfa integer not null default 0 check(budget_fcfa>=0),
 status text not null default 'draft' check(status in ('draft','scheduled','active','completed','cancelled')),
 created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create table if not exists public.cyber_audit_logs (
 id bigint generated always as identity primary key, actor_id uuid references auth.users(id) on delete set null,
 action text not null, entity_type text not null, entity_id text, details jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now()
);
create index if not exists cyber_work_assignments_order_idx on public.cyber_work_assignments(order_id);
create index if not exists cyber_complaints_status_idx on public.cyber_complaints(status,created_at desc);
create index if not exists cyber_incidents_status_idx on public.cyber_incidents(status,created_at desc);
create index if not exists cyber_audit_logs_created_idx on public.cyber_audit_logs(created_at desc);
create index if not exists cyber_audit_logs_actor_idx on public.cyber_audit_logs(actor_id,created_at desc);

do $$
declare t text;
begin
 foreach t in array array['cyber_collaborators','cyber_partners','cyber_official_locations','cyber_suppliers','cyber_work_assignments','cyber_complaints','cyber_incidents','cyber_goals','cyber_campaigns','cyber_audit_logs'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('drop policy if exists %I on public.%I',t||'_admin_all',t);
  execute format('create policy %I on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())',t||'_admin_all',t);
 end loop;
end $$;
