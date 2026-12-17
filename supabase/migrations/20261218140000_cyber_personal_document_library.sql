-- CYBER personal document library: additive, private, and owner-scoped.
create table if not exists public.cyber_personal_documents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  order_id uuid null references public.orders(id) on delete set null,
  title text not null check (char_length(trim(title)) between 1 and 180),
  category text not null default 'autre',
  storage_path text not null unique,
  mime_type text,
  size_bytes bigint not null default 0 check (size_bytes >= 0 and size_bytes <= 10485760),
  source text not null default 'client_upload' check (source in ('client_upload','staff_delivery','imported')),
  created_at timestamptz not null default now()
);

create index if not exists cyber_personal_documents_owner_created_idx
  on public.cyber_personal_documents(owner_id, created_at desc);
create index if not exists cyber_personal_documents_order_idx
  on public.cyber_personal_documents(order_id) where order_id is not null;

alter table public.cyber_personal_documents enable row level security;

drop policy if exists cyber_personal_documents_read on public.cyber_personal_documents;
create policy cyber_personal_documents_read on public.cyber_personal_documents
for select to authenticated
using (owner_id = auth.uid() or public.is_admin());

drop policy if exists cyber_personal_documents_insert on public.cyber_personal_documents;
create policy cyber_personal_documents_insert on public.cyber_personal_documents
for insert to authenticated
with check (
  (owner_id = auth.uid() and source = 'client_upload')
  or (public.is_admin() and source in ('staff_delivery','imported'))
);

drop policy if exists cyber_personal_documents_update on public.cyber_personal_documents;
create policy cyber_personal_documents_update on public.cyber_personal_documents
for update to authenticated
using (owner_id = auth.uid() or public.is_admin())
with check (owner_id = auth.uid() or public.is_admin());

drop policy if exists cyber_personal_documents_delete on public.cyber_personal_documents;
create policy cyber_personal_documents_delete on public.cyber_personal_documents
for delete to authenticated
using (owner_id = auth.uid() or public.is_admin());

grant select, insert, update, delete on public.cyber_personal_documents to authenticated;

-- Files remain in the existing private order-files bucket. A user can only
-- upload beneath their own UUID folder; reading/deleting requires a library row.
drop policy if exists cyber_personal_documents_storage_insert on storage.objects;
create policy cyber_personal_documents_storage_insert on storage.objects
for insert to authenticated
with check (
  bucket_id = 'order-files'
  and (
    public.is_admin()
    or (storage.foldername(name))[1] = auth.uid()::text
  )
);

drop policy if exists cyber_personal_documents_storage_read on storage.objects;
create policy cyber_personal_documents_storage_read on storage.objects
for select to authenticated
using (
  bucket_id = 'order-files'
  and (
    public.is_admin()
    or exists (
      select 1 from public.cyber_personal_documents d
      where d.storage_path = objects.name and d.owner_id = auth.uid()
    )
  )
);

drop policy if exists cyber_personal_documents_storage_delete on storage.objects;
create policy cyber_personal_documents_storage_delete on storage.objects
for delete to authenticated
using (
  bucket_id = 'order-files'
  and (
    public.is_admin()
    or exists (
      select 1 from public.cyber_personal_documents d
      where d.storage_path = objects.name and d.owner_id = auth.uid()
    )
  )
);
