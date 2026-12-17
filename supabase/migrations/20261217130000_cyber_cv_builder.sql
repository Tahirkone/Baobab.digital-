-- Générateur de CV CYBER : brouillons privés liés à une commande.
create table if not exists public.cyber_cv_drafts (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete cascade,
  order_id uuid not null unique references public.orders(id) on delete cascade,
  template text not null check (template in ('classic','modern','student')),
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists cyber_cv_drafts_client_created_idx
  on public.cyber_cv_drafts(client_id, created_at desc);

alter table public.cyber_cv_drafts enable row level security;
drop policy if exists cyber_cv_drafts_read_own_or_admin on public.cyber_cv_drafts;
create policy cyber_cv_drafts_read_own_or_admin
  on public.cyber_cv_drafts for select to authenticated
  using (client_id = (select auth.uid()) or (select public.is_admin()));
grant select on public.cyber_cv_drafts to authenticated;
revoke insert, update, delete on public.cyber_cv_drafts from anon, authenticated;

create or replace function public.create_cyber_cv_order(
  p_service_id integer,
  p_template text,
  p_data jsonb
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_order_id uuid;
begin
  if v_uid is null or not exists (
    select 1 from public.profiles p where p.id = v_uid and p.role = 'client'
  ) then
    raise exception 'Connexion client requise.';
  end if;
  if p_template not in ('classic','modern','student') then
    raise exception 'Modèle de CV invalide.';
  end if;
  if jsonb_typeof(p_data) is distinct from 'object'
     or length(p_data::text) > 18000 then
    raise exception 'Les informations du CV sont invalides ou trop longues.';
  end if;
  if length(trim(coalesce(p_data->>'firstName',''))) < 1
     or length(trim(coalesce(p_data->>'lastName',''))) < 1
     or length(trim(coalesce(p_data->>'jobTitle',''))) < 2 then
    raise exception 'Renseignez au minimum le nom, le prénom et le poste recherché.';
  end if;
  if exists (
    select 1 from jsonb_each_text(p_data) e where length(e.value) > 3500
  ) then
    raise exception 'Un champ du CV est trop long.';
  end if;
  if not exists (
    select 1 from public.services s
    where s.id = p_service_id and s.active = true
      and s.kind = 'prestation' and s.name ilike '%cv%'
  ) then
    raise exception 'La prestation de création de CV est indisponible.';
  end if;

  v_order_id := public.place_order_with_delivery(
    jsonb_build_array(jsonb_build_object('id', p_service_id, 'qty', 1)),
    'Création automatique de CV — modèle ' || p_template,
    'digital', null, null, null, null
  );

  -- Le tarif doit être fixé/confirmé dans CYBER GESTION avant tout paiement.
  update public.orders
    set total_fcfa = 0, price_finalized = false, updated_at = now()
    where id = v_order_id and client_id = v_uid;

  insert into public.cyber_cv_drafts(client_id, order_id, template, data)
  values (v_uid, v_order_id, p_template, p_data);

  return v_order_id;
end;
$$;

revoke all on function public.create_cyber_cv_order(integer,text,jsonb) from public, anon;
grant execute on function public.create_cyber_cv_order(integer,text,jsonb) to authenticated;
