-- Add configurable CYBER delivery options without changing existing orders or payment workflows.
alter table public.app_settings
  add column if not exists delivery_digital_enabled boolean not null default true,
  add column if not exists delivery_home_enabled boolean not null default false,
  add column if not exists delivery_home_cities text[] not null default '{}'::text[],
  add column if not exists delivery_home_fee_fcfa integer not null default 0 check (delivery_home_fee_fcfa >= 0),
  add column if not exists delivery_pickup_enabled boolean not null default false;

alter table public.orders
  add column if not exists delivery_method text not null default 'digital'
    check (delivery_method in ('digital','home','pickup')),
  add column if not exists delivery_status text not null default 'non_requise'
    check (delivery_status in ('non_requise','a_preparer','en_preparation','prete','en_livraison','livree','disponible_retrait','retiree','echec')),
  add column if not exists delivery_address text,
  add column if not exists delivery_city text,
  add column if not exists delivery_instructions text,
  add column if not exists pickup_point_id uuid;

create table if not exists public.cyber_pickup_points (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 120),
  city text not null check (length(trim(city)) between 2 and 120),
  address text not null check (length(trim(address)) between 3 and 500),
  instructions text,
  active boolean not null default false,
  sort_order integer not null default 0,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists cyber_pickup_points_active_sort_idx
  on public.cyber_pickup_points(active, sort_order, city);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'orders_pickup_point_id_fkey'
      and conrelid = 'public.orders'::regclass
  ) then
    alter table public.orders
      add constraint orders_pickup_point_id_fkey
      foreign key (pickup_point_id)
      references public.cyber_pickup_points(id)
      on delete set null;
  end if;
end
$$;

alter table public.cyber_pickup_points enable row level security;

drop policy if exists cyber_pickup_points_admin_all on public.cyber_pickup_points;
create policy cyber_pickup_points_admin_all
  on public.cyber_pickup_points for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists cyber_pickup_points_client_read_active on public.cyber_pickup_points;
create policy cyber_pickup_points_client_read_active
  on public.cyber_pickup_points for select to anon, authenticated
  using (active = true);

grant select on public.cyber_pickup_points to anon, authenticated;
grant insert, update, delete on public.cyber_pickup_points to authenticated;
