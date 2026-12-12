alter table public.cyber_suppliers
  add column if not exists activity_category text,
  add column if not exists address text,
  add column if not exists rating integer;

do $$ begin
  if not exists (select 1 from pg_constraint where conname='cyber_suppliers_rating_check') then
    alter table public.cyber_suppliers add constraint cyber_suppliers_rating_check
      check (rating is null or rating between 1 and 5);
  end if;
end $$;

create table if not exists public.cyber_supplier_purchases (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.cyber_suppliers(id) on delete restrict,
  purchase_date date not null default current_date,
  due_date date,
  invoice_number text,
  total_fcfa integer not null check (total_fcfa > 0),
  document_path text,
  status text not null default 'open' check (status in ('open','partially_paid','paid','cancelled')),
  notes text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.cyber_supplier_purchase_items (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.cyber_supplier_purchases(id) on delete cascade,
  item_name text not null,
  quantity numeric(12,3) not null check (quantity > 0),
  unit text not null default 'unité',
  unit_price_fcfa integer not null check (unit_price_fcfa >= 0),
  line_total_fcfa integer not null check (line_total_fcfa >= 0),
  created_at timestamptz not null default now()
);

create table if not exists public.cyber_supplier_payments (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.cyber_supplier_purchases(id) on delete restrict,
  amount_fcfa integer not null check (amount_fcfa > 0),
  payment_date date not null default current_date,
  method text not null check (method in ('orange_money','cash','bank','other')),
  reference text,
  proof_path text,
  notes text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create index if not exists cyber_supplier_purchases_supplier_date_idx
  on public.cyber_supplier_purchases(supplier_id,purchase_date desc);
create index if not exists cyber_supplier_purchase_items_name_idx
  on public.cyber_supplier_purchase_items(lower(item_name));
create index if not exists cyber_supplier_payments_purchase_idx
  on public.cyber_supplier_payments(purchase_id,payment_date desc);

alter table public.cyber_supplier_purchases enable row level security;
alter table public.cyber_supplier_purchase_items enable row level security;
alter table public.cyber_supplier_payments enable row level security;

drop policy if exists cyber_supplier_purchases_admin_all on public.cyber_supplier_purchases;
create policy cyber_supplier_purchases_admin_all on public.cyber_supplier_purchases
  for all to authenticated using ((select public.is_admin()))
  with check ((select public.is_admin()));

drop policy if exists cyber_supplier_purchase_items_admin_all on public.cyber_supplier_purchase_items;
create policy cyber_supplier_purchase_items_admin_all on public.cyber_supplier_purchase_items
  for all to authenticated using ((select public.is_admin()))
  with check ((select public.is_admin()));

drop policy if exists cyber_supplier_payments_admin_all on public.cyber_supplier_payments;
create policy cyber_supplier_payments_admin_all on public.cyber_supplier_payments
  for all to authenticated using ((select public.is_admin()))
  with check ((select public.is_admin()));

grant select,insert,update,delete on public.cyber_supplier_purchases to authenticated;
grant select,insert,update,delete on public.cyber_supplier_purchase_items to authenticated;
grant select,insert,update,delete on public.cyber_supplier_payments to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('supplier-documents','supplier-documents',false,10485760,
  array['application/pdf','image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

drop policy if exists cyber_supplier_documents_admin_select on storage.objects;
create policy cyber_supplier_documents_admin_select on storage.objects
  for select to authenticated using (bucket_id='supplier-documents' and (select public.is_admin()));

drop policy if exists cyber_supplier_documents_admin_insert on storage.objects;
create policy cyber_supplier_documents_admin_insert on storage.objects
  for insert to authenticated with check (bucket_id='supplier-documents' and (select public.is_admin()));

drop policy if exists cyber_supplier_documents_admin_update on storage.objects;
create policy cyber_supplier_documents_admin_update on storage.objects
  for update to authenticated using (bucket_id='supplier-documents' and (select public.is_admin()))
  with check (bucket_id='supplier-documents' and (select public.is_admin()));

drop policy if exists cyber_supplier_documents_admin_delete on storage.objects;
create policy cyber_supplier_documents_admin_delete on storage.objects
  for delete to authenticated using (bucket_id='supplier-documents' and (select public.is_admin()));
