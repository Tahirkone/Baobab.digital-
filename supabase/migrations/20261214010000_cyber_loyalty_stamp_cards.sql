-- CYBER CLIENT — carte de fidélité à tampons (4 achats de secrétariat = 1 cadeau)
-- L'ancien système de points est conservé pour l'historique, mais son attribution est désactivée.
update public.cyber_loyalty_settings set enabled = false, updated_at = now() where singleton = true;

create table if not exists public.cyber_loyalty_cards (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete restrict,
  cycle_number integer not null check (cycle_number > 0),
  stamp_count integer not null default 0 check (stamp_count between 0 and 4),
  status text not null default 'collecting'
    check (status in ('collecting','reward_available','gift_requested','completed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (client_id, cycle_number)
);
create unique index if not exists cyber_loyalty_one_open_card_per_client
  on public.cyber_loyalty_cards(client_id)
  where status in ('collecting','reward_available','gift_requested');
create index if not exists cyber_loyalty_cards_client_date
  on public.cyber_loyalty_cards(client_id, cycle_number desc);

create table if not exists public.cyber_loyalty_card_stamps (
  id uuid primary key default gen_random_uuid(),
  card_id uuid not null references public.cyber_loyalty_cards(id) on delete restrict,
  client_id uuid not null references public.profiles(id) on delete restrict,
  order_id uuid not null references public.orders(id) on delete restrict,
  payment_id uuid not null references public.payments(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique(order_id),
  unique(payment_id)
);
create index if not exists cyber_loyalty_card_stamps_card_date
  on public.cyber_loyalty_card_stamps(card_id, created_at);

create table if not exists public.cyber_loyalty_card_redemptions (
  id uuid primary key default gen_random_uuid(),
  card_id uuid not null references public.cyber_loyalty_cards(id) on delete restrict,
  client_id uuid not null references public.profiles(id) on delete restrict,
  reward_type text not null check (reward_type in ('letter','cv','typing')),
  reward_label text not null,
  order_id uuid unique references public.orders(id) on delete restrict,
  status text not null default 'in_progress' check (status in ('in_progress','completed','cancelled')),
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists cyber_loyalty_card_redemptions_client_date
  on public.cyber_loyalty_card_redemptions(client_id, created_at desc);

alter table public.orders
  add column if not exists loyalty_card_id uuid references public.cyber_loyalty_cards(id) on delete restrict,
  add column if not exists loyalty_redemption_id uuid references public.cyber_loyalty_card_redemptions(id) on delete restrict;

alter table public.cyber_loyalty_cards enable row level security;
alter table public.cyber_loyalty_card_stamps enable row level security;
alter table public.cyber_loyalty_card_redemptions enable row level security;

drop policy if exists cyber_loyalty_cards_read_own on public.cyber_loyalty_cards;
create policy cyber_loyalty_cards_read_own on public.cyber_loyalty_cards
  for select to authenticated using (client_id = (select auth.uid()) or (select public.is_admin()));
drop policy if exists cyber_loyalty_stamps_read_own on public.cyber_loyalty_card_stamps;
create policy cyber_loyalty_stamps_read_own on public.cyber_loyalty_card_stamps
  for select to authenticated using (client_id = (select auth.uid()) or (select public.is_admin()));
drop policy if exists cyber_loyalty_card_redemptions_read_own on public.cyber_loyalty_card_redemptions;
create policy cyber_loyalty_card_redemptions_read_own on public.cyber_loyalty_card_redemptions
  for select to authenticated using (client_id = (select auth.uid()) or (select public.is_admin()));

grant select on public.cyber_loyalty_cards to authenticated;
grant select on public.cyber_loyalty_card_stamps to authenticated;
grant select on public.cyber_loyalty_card_redemptions to authenticated;
revoke insert, update, delete on public.cyber_loyalty_cards from anon, authenticated;
revoke insert, update, delete on public.cyber_loyalty_card_stamps from anon, authenticated;
revoke insert, update, delete on public.cyber_loyalty_card_redemptions from anon, authenticated;

create or replace function public.award_cyber_loyalty_card_stamp()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_client uuid;
  v_total integer;
  v_finalized boolean;
  v_order_status text;
  v_paid bigint;
  v_card public.cyber_loyalty_cards%rowtype;
begin
  if new.status <> 'confirme' then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'confirme' then return new; end if;

  select o.client_id, o.total_fcfa, o.price_finalized, o.status
    into v_client, v_total, v_finalized, v_order_status
  from public.orders o where o.id = new.order_id;
  if v_client is null or not coalesce(v_finalized,false) or v_order_status = 'annulee' then return new; end if;

  select coalesce(sum(p.amount_fcfa),0) into v_paid
  from public.payments p
  where p.order_id = new.order_id and p.status = 'confirme';
  if v_total <= 0 or v_paid < v_total then return new; end if;

  if not exists (
    select 1
    from public.order_items oi
    join public.services s on s.id = oi.service_id
    where oi.order_id = new.order_id
      and s.category = 'secretariat_documents'
      and s.kind = 'prestation'
  ) then return new; end if;

  -- Sérialise les attributions d'un même client pour éviter deux tampons concurrents.
  perform 1 from public.profiles p where p.id = v_client for update;

  select * into v_card
  from public.cyber_loyalty_cards c
  where c.client_id = v_client
    and c.status = 'collecting'
  order by c.cycle_number desc
  limit 1
  for update;

  if not found then
    if exists (
      select 1 from public.cyber_loyalty_cards c
      where c.client_id = v_client and c.status in ('reward_available','gift_requested')
    ) then
      return new;
    end if;
    insert into public.cyber_loyalty_cards(client_id, cycle_number)
    values (
      v_client,
      coalesce((select max(cycle_number) + 1 from public.cyber_loyalty_cards c where c.client_id = v_client),1)
    )
    returning * into v_card;
  end if;

  insert into public.cyber_loyalty_card_stamps(card_id,client_id,order_id,payment_id)
  values (v_card.id,v_client,new.order_id,new.id)
  on conflict do nothing;

  if found then
    update public.cyber_loyalty_cards
    set stamp_count = least(stamp_count + 1,4),
        status = case when stamp_count + 1 >= 4 then 'reward_available' else 'collecting' end,
        updated_at = now()
    where id = v_card.id;
  end if;
  return new;
end;
$$;

drop trigger if exists cyber_loyalty_card_payment_stamp on public.payments;
create trigger cyber_loyalty_card_payment_stamp
  after insert or update of status on public.payments
  for each row execute function public.award_cyber_loyalty_card_stamp();

create or replace function public.request_cyber_loyalty_gift(p_reward_type text)
returns table(order_id uuid, order_number text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_client uuid := auth.uid();
  v_card public.cyber_loyalty_cards%rowtype;
  v_redemption_id uuid;
  v_order_id uuid;
  v_order_number text;
  v_label text;
  v_description text;
begin
  if v_client is null then raise exception 'Connectez-vous pour utiliser votre cadeau.'; end if;
  if p_reward_type not in ('letter','cv','typing') then raise exception 'Choix de cadeau invalide.'; end if;

  select * into v_card
  from public.cyber_loyalty_cards c
  where c.client_id = v_client and c.status = 'reward_available'
  order by c.cycle_number desc
  limit 1
  for update;
  if not found or v_card.stamp_count < 4 then
    raise exception 'Votre carte doit comporter 4 tampons avant de choisir un cadeau.';
  end if;

  v_label := case p_reward_type
    when 'letter' then 'Lettre gratuite (motivation, demande ou autre) — 3 pages maximum'
    when 'cv' then 'CV professionnel gratuit'
    when 'typing' then 'Saisie gratuite — 3 pages maximum'
  end;
  v_description := 'CADEAU CARTE DE FIDÉLITÉ CYBER : ' || v_label ||
    '. Prestation de secrétariat offerte après 4 commandes éligibles payées.';

  insert into public.cyber_loyalty_card_redemptions(card_id,client_id,reward_type,reward_label)
  values (v_card.id,v_client,p_reward_type,v_label)
  returning id into v_redemption_id;

  insert into public.orders(
    client_id,status,description,total_fcfa,created_by,price_finalized,
    delivery_method,delivery_status,delivery_fee_fcfa,loyalty_card_id,loyalty_redemption_id
  )
  values (
    v_client,'nouvelle_demande',v_description,0,'loyalty',true,
    'digital','non_requise',0,v_card.id,v_redemption_id
  )
  returning id, number into v_order_id, v_order_number;

  insert into public.order_items(order_id,service_id,name_snapshot,unit_price_fcfa,quantity)
  values (v_order_id,null,'CADEAU FIDÉLITÉ — ' || v_label,0,1);

  update public.cyber_loyalty_card_redemptions
  set order_id = v_order_id
  where id = v_redemption_id;

  update public.cyber_loyalty_cards
  set status = 'gift_requested', updated_at = now()
  where id = v_card.id;

  insert into public.notifications(user_id,title,body,type,order_id)
  values (v_client,'Votre cadeau fidélité est enregistré',
    'Votre demande de cadeau (' || v_label || ') est visible dans CYBER GESTION comme une commande gratuite.',
    'commande',v_order_id);

  return query select v_order_id,v_order_number;
end;
$$;

create or replace function public.finish_cyber_loyalty_gift_order()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_card_id uuid;
  v_client uuid;
begin
  if new.loyalty_card_id is null or new.status = old.status then return new; end if;

  if new.status = 'terminee' then
    update public.cyber_loyalty_card_redemptions
    set status = 'completed', completed_at = now()
    where order_id = new.id and status = 'in_progress';
    update public.cyber_loyalty_cards
    set status = 'completed', updated_at = now()
    where id = new.loyalty_card_id and status = 'gift_requested'
    returning client_id into v_client;
    if v_client is not null then
      insert into public.cyber_loyalty_cards(client_id,cycle_number)
      values (
        v_client,
        coalesce((select max(cycle_number) + 1 from public.cyber_loyalty_cards where client_id = v_client),2)
      )
      on conflict (client_id,cycle_number) do nothing;
    end if;
  elsif new.status = 'annulee' then
    update public.cyber_loyalty_card_redemptions
    set status = 'cancelled'
    where order_id = new.id and status = 'in_progress';
    update public.cyber_loyalty_cards
    set status = 'reward_available', updated_at = now()
    where id = new.loyalty_card_id and status = 'gift_requested';
  end if;
  return new;
end;
$$;

drop trigger if exists cyber_loyalty_gift_order_finished on public.orders;
create trigger cyber_loyalty_gift_order_finished
  after update of status on public.orders
  for each row execute function public.finish_cyber_loyalty_gift_order();

revoke all on function public.award_cyber_loyalty_card_stamp() from public, anon, authenticated;
revoke all on function public.finish_cyber_loyalty_gift_order() from public, anon, authenticated;
revoke all on function public.request_cyber_loyalty_gift(text) from public, anon;
grant execute on function public.request_cyber_loyalty_gift(text) to authenticated;
