-- CYBER Freemium: offres, catalogue de services, quotas, abonnements et consommation.
-- Migration additive : aucune table ni commande existante n'est remplacée.
create table if not exists public.cyber_subscription_plans (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code in ('gratuit','basic','premium')),
  name text not null,
  description text,
  price_fcfa bigint,
  duration_days integer,
  active boolean not null default false,
  published boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (price_fcfa is null or price_fcfa >= 0),
  check (duration_days is null or duration_days > 0),
  check (code <> 'gratuit' or price_fcfa = 0)
);

create table if not exists public.cyber_subscription_services (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  description text,
  unit_label text not null default 'utilisation',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.cyber_plan_entitlements (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.cyber_subscription_plans(id) on delete cascade,
  service_id uuid not null references public.cyber_subscription_services(id) on delete cascade,
  quota bigint,
  max_units_per_action integer,
  enabled boolean not null default true,
  unique(plan_id, service_id),
  check (quota is null or quota >= 0),
  check (max_units_per_action is null or max_units_per_action > 0)
);

create table if not exists public.cyber_subscriptions (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete restrict,
  plan_id uuid not null references public.cyber_subscription_plans(id) on delete restrict,
  status text not null default 'pending' check (status in ('pending','active','expired','suspended','cancelled')),
  price_paid_fcfa bigint not null default 0 check (price_paid_fcfa >= 0),
  starts_at timestamptz,
  ends_at timestamptz,
  payment_method text,
  payment_reference text,
  admin_note text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or starts_at is null or ends_at > starts_at)
);
create index if not exists cyber_subscriptions_client_status_dates
  on public.cyber_subscriptions(client_id, status, ends_at desc);
create unique index if not exists cyber_subscriptions_one_active_per_client
  on public.cyber_subscriptions(client_id) where status = 'active';

create table if not exists public.cyber_client_service_overrides (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete cascade,
  service_id uuid not null references public.cyber_subscription_services(id) on delete cascade,
  quota bigint,
  max_units_per_action integer,
  enabled boolean not null default true,
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  reason text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (quota is null or quota >= 0),
  check (max_units_per_action is null or max_units_per_action > 0),
  check (ends_at is null or ends_at > starts_at)
);
create index if not exists cyber_client_service_overrides_lookup
  on public.cyber_client_service_overrides(client_id, service_id, ends_at);

create table if not exists public.cyber_service_usage (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete restrict,
  service_id uuid not null references public.cyber_subscription_services(id) on delete restrict,
  units bigint not null check (units > 0),
  period_start timestamptz not null,
  period_end timestamptz,
  source text not null default 'client',
  reference_id text,
  created_at timestamptz not null default now()
);
create index if not exists cyber_service_usage_client_period
  on public.cyber_service_usage(client_id, service_id, period_start, created_at);

alter table public.cyber_subscription_plans enable row level security;
alter table public.cyber_subscription_services enable row level security;
alter table public.cyber_plan_entitlements enable row level security;
alter table public.cyber_subscriptions enable row level security;
alter table public.cyber_client_service_overrides enable row level security;
alter table public.cyber_service_usage enable row level security;

drop policy if exists cyber_plans_public_read on public.cyber_subscription_plans;
create policy cyber_plans_public_read on public.cyber_subscription_plans
  for select to anon, authenticated using (published = true and active = true or (select public.is_admin()));
drop policy if exists cyber_plans_admin_all on public.cyber_subscription_plans;
create policy cyber_plans_admin_all on public.cyber_subscription_plans
  for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

drop policy if exists cyber_subscription_services_read on public.cyber_subscription_services;
create policy cyber_subscription_services_read on public.cyber_subscription_services
  for select to anon, authenticated using (active = true or (select public.is_admin()));
drop policy if exists cyber_subscription_services_admin_all on public.cyber_subscription_services;
create policy cyber_subscription_services_admin_all on public.cyber_subscription_services
  for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

drop policy if exists cyber_entitlements_read on public.cyber_plan_entitlements;
create policy cyber_entitlements_read on public.cyber_plan_entitlements
  for select to anon, authenticated using (
    exists (select 1 from public.cyber_subscription_plans p where p.id = plan_id and p.active = true and p.published = true)
    or (select public.is_admin())
  );
drop policy if exists cyber_entitlements_admin_all on public.cyber_plan_entitlements;
create policy cyber_entitlements_admin_all on public.cyber_plan_entitlements
  for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

drop policy if exists cyber_subscriptions_read_own on public.cyber_subscriptions;
create policy cyber_subscriptions_read_own on public.cyber_subscriptions
  for select to authenticated using (client_id = (select auth.uid()) or (select public.is_admin()));
drop policy if exists cyber_subscriptions_admin_all on public.cyber_subscriptions;
create policy cyber_subscriptions_admin_all on public.cyber_subscriptions
  for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

drop policy if exists cyber_overrides_read_own on public.cyber_client_service_overrides;
create policy cyber_overrides_read_own on public.cyber_client_service_overrides
  for select to authenticated using (client_id = (select auth.uid()) or (select public.is_admin()));
drop policy if exists cyber_overrides_admin_all on public.cyber_client_service_overrides;
create policy cyber_overrides_admin_all on public.cyber_client_service_overrides
  for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

drop policy if exists cyber_usage_read_own on public.cyber_service_usage;
create policy cyber_usage_read_own on public.cyber_service_usage
  for select to authenticated using (client_id = (select auth.uid()) or (select public.is_admin()));

grant select on public.cyber_subscription_plans, public.cyber_subscription_services, public.cyber_plan_entitlements to anon, authenticated;
grant select on public.cyber_subscriptions, public.cyber_client_service_overrides, public.cyber_service_usage to authenticated;
grant insert, update, delete on public.cyber_subscription_plans, public.cyber_subscription_services, public.cyber_plan_entitlements, public.cyber_subscriptions, public.cyber_client_service_overrides to authenticated;
revoke insert, update, delete on public.cyber_service_usage from anon, authenticated;

-- Les prix des offres payantes restent NULL jusqu'à leur saisie dans CYBER GESTION.
insert into public.cyber_subscription_plans(code,name,description,price_fcfa,duration_days,active,published,sort_order)
values
 ('gratuit','GRATUIT','Accès gratuit aux services configurés.',0,null,true,true,0),
 ('basic','BASIC','Formule payante configurable depuis CYBER GESTION.',null,null,false,false,1),
 ('premium','PREMIUM','Formule avancée configurable depuis CYBER GESTION.',null,null,false,false,2)
on conflict (code) do nothing;

insert into public.cyber_subscription_services(code,name,description,unit_label)
values
 ('pdf_merge','Fusionner des PDF','Fusion de plusieurs fichiers PDF.','fichier'),
 ('pdf_split','Diviser un PDF','Extraire ou séparer les pages PDF.','page'),
 ('pdf_rotate_delete','Tourner ou supprimer des pages PDF','Modification de pages PDF.','page'),
 ('pdf_optimize','Optimiser un PDF','Compression et optimisation.','page'),
 ('photos_to_pdf','Créer un PDF depuis des photos','Assemblage de photos en PDF.','photo'),
 ('pdf_sign','Signer un PDF','Ajout de signature.','document'),
 ('pdf_page_numbers','Numéroter un PDF','Ajout de numéros de page.','page'),
 ('pdf_ocr','OCR PDF','Extraction de texte depuis un PDF.','page'),
 ('pdf_to_word','PDF vers Word modifiable','Conversion PDF en document Word.','page'),
 ('word_to_pdf','Word vers PDF','Conversion de documents Word.','document'),
 ('excel_to_pdf','Excel/CSV vers PDF','Conversion de tableurs en PDF.','document'),
 ('cv_creation','Créer un CV professionnel','Prestation CV.','CV'),
 ('letter_creation','Créer une lettre','Prestation lettre.','lettre')
on conflict (code) do nothing;

-- Enregistre la consommation de façon atomique. Les services coûteux devront appeler
-- cette fonction côté serveur avant de lancer leur traitement.
create or replace function public.consume_cyber_service_quota(p_service_code text, p_units bigint default 1, p_reference_id text default null)
returns table(allowed boolean, reason text, used_units bigint, quota bigint, remaining_units bigint, plan_code text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_client uuid := auth.uid();
  v_service public.cyber_subscription_services%rowtype;
  v_plan public.cyber_subscription_plans%rowtype;
  v_entitlement public.cyber_plan_entitlements%rowtype;
  v_override public.cyber_client_service_overrides%rowtype;
  v_period_start timestamptz;
  v_period_end timestamptz;
  v_used bigint;
  v_limit bigint;
  v_max_action integer;
begin
  if v_client is null then
    return query select false, 'authentication_required', 0::bigint, 0::bigint, 0::bigint, null::text; return;
  end if;
  if p_units is null or p_units <= 0 or p_units > 100000 then
    return query select false, 'invalid_units', 0::bigint, 0::bigint, 0::bigint, null::text; return;
  end if;
  select * into v_service from public.cyber_subscription_services s
    where s.code = p_service_code and s.active = true;
  if not found then
    return query select false, 'service_unavailable', 0::bigint, 0::bigint, 0::bigint, null::text; return;
  end if;

  select p.* into v_plan
  from public.cyber_subscriptions sub
  join public.cyber_subscription_plans p on p.id = sub.plan_id
  where sub.client_id = v_client and sub.status = 'active'
    and sub.starts_at <= now() and (sub.ends_at is null or sub.ends_at > now())
    and p.active = true
  order by sub.ends_at desc nulls first limit 1;

  if not found then
    select * into v_plan from public.cyber_subscription_plans
      where code = 'gratuit' and active = true and published = true;
  end if;
  if v_plan.id is null then
    return query select false, 'no_active_plan', 0::bigint, 0::bigint, 0::bigint, null::text; return;
  end if;

  select * into v_override from public.cyber_client_service_overrides o
    where o.client_id = v_client and o.service_id = v_service.id and o.enabled = true
      and o.starts_at <= now() and (o.ends_at is null or o.ends_at > now())
    order by o.created_at desc limit 1;
  if found then
    v_limit := v_override.quota;
    v_max_action := v_override.max_units_per_action;
  else
    select * into v_entitlement from public.cyber_plan_entitlements e
      where e.plan_id = v_plan.id and e.service_id = v_service.id and e.enabled = true;
    if not found then
      return query select false, 'not_included_in_plan', 0::bigint, 0::bigint, 0::bigint, v_plan.code; return;
    end if;
    v_limit := v_entitlement.quota;
    v_max_action := v_entitlement.max_units_per_action;
  end if;

  if v_max_action is not null and p_units > v_max_action then
    return query select false, 'action_limit_reached', 0::bigint, coalesce(v_limit, -1), 0::bigint, v_plan.code; return;
  end if;

  v_period_start := coalesce(
    (select sub.starts_at from public.cyber_subscriptions sub
      where sub.client_id = v_client and sub.plan_id = v_plan.id and sub.status = 'active'
        and sub.starts_at <= now() and (sub.ends_at is null or sub.ends_at > now())
      order by sub.ends_at desc nulls first limit 1),
    date_trunc('month', now())
  );
  v_period_end := coalesce(
    (select sub.ends_at from public.cyber_subscriptions sub
      where sub.client_id = v_client and sub.plan_id = v_plan.id and sub.status = 'active'
        and sub.starts_at <= now() and (sub.ends_at is null or sub.ends_at > now())
      order by sub.ends_at desc nulls first limit 1),
    date_trunc('month', now()) + interval '1 month'
  );

  perform 1 from public.profiles p where p.id = v_client for update;
  select coalesce(sum(u.units),0) into v_used from public.cyber_service_usage u
    where u.client_id = v_client and u.service_id = v_service.id
      and u.period_start = v_period_start;

  if v_limit is not null and v_used + p_units > v_limit then
    return query select false, 'quota_exceeded', v_used, v_limit, greatest(v_limit-v_used,0), v_plan.code; return;
  end if;

  insert into public.cyber_service_usage(client_id,service_id,units,period_start,period_end,reference_id)
  values(v_client,v_service.id,p_units,v_period_start,v_period_end,p_reference_id);
  return query select true, 'allowed', v_used + p_units, coalesce(v_limit,-1),
    case when v_limit is null then -1 else greatest(v_limit-v_used-p_units,0) end, v_plan.code;
end;
$$;

revoke all on function public.consume_cyber_service_quota(text,bigint,text) from public, anon;
grant execute on function public.consume_cyber_service_quota(text,bigint,text) to authenticated;
