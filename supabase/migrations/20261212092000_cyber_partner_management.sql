-- Extend independent partner management without changing existing partner or mission records.
create table if not exists public.cyber_partner_services (
 id uuid primary key default gen_random_uuid(),
 partner_id uuid not null references public.cyber_partners(id) on delete restrict,
 service_name text not null check (length(trim(service_name)) between 2 and 180),
 description text,
 unit text not null default 'prestation',
 partner_price_fcfa integer check (partner_price_fcfa is null or partner_price_fcfa >= 0),
 cyber_price_fcfa integer check (cyber_price_fcfa is null or cyber_price_fcfa >= 0),
 active boolean not null default true,
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists cyber_partner_services_partner_idx on public.cyber_partner_services(partner_id,active);
create table if not exists public.cyber_partner_agreements (
 id uuid primary key default gen_random_uuid(),
 partner_id uuid not null references public.cyber_partners(id) on delete restrict,
 title text not null check (length(trim(title)) between 2 and 180),
 agreement_type text not null default 'service' check (agreement_type in ('service','commission','distribution','other')),
 starts_on date,
 ends_on date,
 terms text,
 status text not null default 'draft' check (status in ('draft','active','expired','terminated')),
 document_path text,
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check (ends_on is null or starts_on is null or ends_on >= starts_on)
);
create index if not exists cyber_partner_agreements_partner_idx on public.cyber_partner_agreements(partner_id,status);
create table if not exists public.cyber_partner_transactions (
 id uuid primary key default gen_random_uuid(),
 partner_id uuid not null references public.cyber_partners(id) on delete restrict,
 assignment_id uuid references public.cyber_work_assignments(id) on delete set null,
 transaction_type text not null check (transaction_type in ('payment_to_partner','commission_due_to_cyber','refund','other')),
 label text not null check (length(trim(label)) between 2 and 240),
 amount_fcfa integer not null check (amount_fcfa > 0),
 transaction_date date not null default current_date,
 payment_method text,
 reference text,
 document_path text,
 notes text,
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now()
);
create index if not exists cyber_partner_transactions_partner_idx on public.cyber_partner_transactions(partner_id,transaction_date desc);
create index if not exists cyber_partner_transactions_assignment_idx on public.cyber_partner_transactions(assignment_id);
alter table public.cyber_partner_services enable row level security;
alter table public.cyber_partner_agreements enable row level security;
alter table public.cyber_partner_transactions enable row level security;
drop policy if exists cyber_partner_services_admin_all on public.cyber_partner_services;
create policy cyber_partner_services_admin_all on public.cyber_partner_services for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists cyber_partner_agreements_admin_all on public.cyber_partner_agreements;
create policy cyber_partner_agreements_admin_all on public.cyber_partner_agreements for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists cyber_partner_transactions_admin_all on public.cyber_partner_transactions;
create policy cyber_partner_transactions_admin_all on public.cyber_partner_transactions for all to authenticated using (public.is_admin()) with check (public.is_admin());
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('partner-documents','partner-documents',false,10485760,array['application/pdf','image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=false,file_size_limit=10485760,allowed_mime_types=excluded.allowed_mime_types;
drop policy if exists cyber_partner_documents_admin_select on storage.objects;
create policy cyber_partner_documents_admin_select on storage.objects for select to authenticated using (bucket_id='partner-documents' and public.is_admin());
drop policy if exists cyber_partner_documents_admin_insert on storage.objects;
create policy cyber_partner_documents_admin_insert on storage.objects for insert to authenticated with check (bucket_id='partner-documents' and public.is_admin());
drop policy if exists cyber_partner_documents_admin_update on storage.objects;
create policy cyber_partner_documents_admin_update on storage.objects for update to authenticated using (bucket_id='partner-documents' and public.is_admin()) with check (bucket_id='partner-documents' and public.is_admin());
drop policy if exists cyber_partner_documents_admin_delete on storage.objects;
create policy cyber_partner_documents_admin_delete on storage.objects for delete to authenticated using (bucket_id='partner-documents' and public.is_admin());
