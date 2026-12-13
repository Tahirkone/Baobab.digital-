-- CYBER CLIENT: customer reviews, referral rewards and activation of loyalty.
create table if not exists public.cyber_order_reviews (
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null unique references public.orders(id) on delete restrict,
 client_id uuid not null references public.profiles(id) on delete restrict,
 rating integer not null check (rating between 1 and 5),
 comment text check (comment is null or length(comment) <= 1200),
 created_at timestamptz not null default now()
);
create index if not exists cyber_order_reviews_client_date_idx on public.cyber_order_reviews(client_id,created_at desc);
alter table public.cyber_order_reviews enable row level security;
drop policy if exists cyber_order_reviews_read_own_or_admin on public.cyber_order_reviews;
create policy cyber_order_reviews_read_own_or_admin on public.cyber_order_reviews for select to authenticated
 using (client_id=(select auth.uid()) or (select public.is_admin()));
grant select on public.cyber_order_reviews to authenticated;

create or replace function public.submit_cyber_order_review(p_order_id uuid,p_rating integer,p_comment text default null)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_uid uuid:=auth.uid(); v_status text; v_total integer; v_paid bigint; v_review_id uuid; v_comment text:=nullif(btrim(coalesce(p_comment,'')),'');
begin
 if v_uid is null or not exists(select 1 from public.profiles p where p.id=v_uid and p.role='client') then raise exception 'Connexion client requise.'; end if;
 if p_rating is null or p_rating<1 or p_rating>5 then raise exception 'La note doit être comprise entre 1 et 5 étoiles.'; end if;
 if length(coalesce(v_comment,''))>1200 then raise exception 'Le commentaire est trop long.'; end if;
 select o.status,o.total_fcfa into v_status,v_total from public.orders o where o.id=p_order_id and o.client_id=v_uid;
 if not found then raise exception 'Commande introuvable.'; end if;
 if v_status<>'terminee' then raise exception 'Vous pourrez noter cette commande lorsqu’elle sera terminée.'; end if;
 select coalesce(sum(p.amount_fcfa),0) into v_paid from public.payments p where p.order_id=p_order_id and p.status='confirme';
 if coalesce(v_total,0)>0 and v_paid<v_total then raise exception 'Le paiement intégral doit être confirmé avant de déposer un avis.'; end if;
 insert into public.cyber_order_reviews(order_id,client_id,rating,comment) values(p_order_id,v_uid,p_rating,v_comment) returning id into v_review_id;
 return v_review_id;
exception when unique_violation then raise exception 'Vous avez déjà déposé un avis pour cette commande.';
end $$;
revoke all on function public.submit_cyber_order_review(uuid,integer,text) from public,anon,authenticated;
grant execute on function public.submit_cyber_order_review(uuid,integer,text) to authenticated;

create table if not exists public.cyber_referral_settings (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default true,
 referrer_points integer not null default 10 check(referrer_points between 0 and 100000),
 referred_points integer not null default 10 check(referred_points between 0 and 100000),
 updated_by uuid references auth.users(id),
 updated_at timestamptz not null default now()
);
insert into public.cyber_referral_settings(singleton,enabled,referrer_points,referred_points)
values(true,true,10,10) on conflict(singleton) do nothing;
create table if not exists public.cyber_referral_codes (
 client_id uuid primary key references public.profiles(id) on delete cascade,
 code text not null unique check(code ~ '^[A-Z0-9]{8,12}$'),
 created_at timestamptz not null default now()
);
create table if not exists public.cyber_referrals (
 id uuid primary key default gen_random_uuid(),
 referrer_id uuid not null references public.profiles(id) on delete restrict,
 referred_id uuid not null unique references public.profiles(id) on delete restrict,
 referral_code text not null,
 status text not null default 'pending' check(status in ('pending','rewarded')),
 first_paid_order_id uuid references public.orders(id) on delete restrict,
 created_at timestamptz not null default now(),
 rewarded_at timestamptz,
 check(referrer_id<>referred_id)
);
create index if not exists cyber_referrals_referrer_date_idx on public.cyber_referrals(referrer_id,created_at desc);
alter table public.cyber_referral_settings enable row level security;
alter table public.cyber_referral_codes enable row level security;
alter table public.cyber_referrals enable row level security;
drop policy if exists cyber_referral_settings_admin_all on public.cyber_referral_settings;
create policy cyber_referral_settings_admin_all on public.cyber_referral_settings for all to authenticated
 using((select public.is_admin())) with check((select public.is_admin()));
drop policy if exists cyber_referral_codes_admin_read on public.cyber_referral_codes;
create policy cyber_referral_codes_admin_read on public.cyber_referral_codes for select to authenticated using((select public.is_admin()));
drop policy if exists cyber_referrals_read_own_or_admin on public.cyber_referrals;
create policy cyber_referrals_read_own_or_admin on public.cyber_referrals for select to authenticated
 using(referrer_id=(select auth.uid()) or referred_id=(select auth.uid()) or (select public.is_admin()));
grant select on public.cyber_referral_settings,public.cyber_referral_codes,public.cyber_referrals to authenticated;
grant insert,update,delete on public.cyber_referral_settings to authenticated;

create or replace function public.get_my_cyber_referral_code()
returns text language plpgsql security definer set search_path=''
as $$
declare v_uid uuid:=auth.uid(); v_code text;
begin
 if v_uid is null or not exists(select 1 from public.profiles p where p.id=v_uid and p.role='client') then raise exception 'Connexion client requise.'; end if;
 select c.code into v_code from public.cyber_referral_codes c where c.client_id=v_uid;
 if v_code is not null then return v_code; end if;
 loop
  v_code:=upper(substr(replace(gen_random_uuid()::text,'-',''),1,10));
  begin
   insert into public.cyber_referral_codes(client_id,code) values(v_uid,v_code);
   return v_code;
  exception when unique_violation then
   select c.code into v_code from public.cyber_referral_codes c where c.client_id=v_uid;
   if v_code is not null then return v_code; end if;
  end;
 end loop;
end $$;

create or replace function public.get_my_cyber_referral_summary()
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_uid uuid:=auth.uid(); v_code text; v_total integer; v_rewarded integer; v_points bigint;
begin
 if v_uid is null or not exists(select 1 from public.profiles p where p.id=v_uid and p.role='client') then raise exception 'Connexion client requise.'; end if;
 v_code:=public.get_my_cyber_referral_code();
 select count(*)::integer,count(*) filter(where r.status='rewarded')::integer into v_total,v_rewarded
 from public.cyber_referrals r where r.referrer_id=v_uid;
 select coalesce(sum(l.points_delta),0)::bigint into v_points from public.cyber_loyalty_ledger l
 where l.client_id=v_uid and l.entry_type='earn' and l.note like 'Bonus parrainage%';
 return jsonb_build_object('code',v_code,'total_referrals',coalesce(v_total,0),'rewarded_referrals',coalesce(v_rewarded,0),'points_earned',coalesce(v_points,0));
end $$;

create or replace function public.apply_cyber_referral_code(p_code text)
returns boolean language plpgsql security definer set search_path=''
as $$
declare v_uid uuid:=auth.uid(); v_referrer uuid;
begin
 if v_uid is null or not exists(select 1 from public.profiles p where p.id=v_uid and p.role='client') then raise exception 'Connexion client requise.'; end if;
 if not coalesce((select s.enabled from public.cyber_referral_settings s where s.singleton=true),false) then raise exception 'Le programme de parrainage est momentanément désactivé.'; end if;
 if exists(select 1 from public.cyber_referrals r where r.referred_id=v_uid) then raise exception 'Un code de parrainage a déjà été associé à ce compte.'; end if;
 if exists(select 1 from public.orders o where o.client_id=v_uid) then raise exception 'Le code doit être ajouté avant votre première commande.'; end if;
 select c.client_id into v_referrer from public.cyber_referral_codes c where c.code=upper(btrim(coalesce(p_code,'')));
 if v_referrer is null then raise exception 'Ce code de parrainage est invalide.'; end if;
 if v_referrer=v_uid then raise exception 'Vous ne pouvez pas utiliser votre propre code.'; end if;
 insert into public.cyber_referrals(referrer_id,referred_id,referral_code) values(v_referrer,v_uid,upper(btrim(p_code)));
 return true;
exception when unique_violation then raise exception 'Un parrainage est déjà associé à ce compte.';
end $$;

create or replace function public.reward_cyber_referral_for_order(p_order_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare v_client uuid; v_status text; v_total integer; v_paid bigint; v_referral public.cyber_referrals%rowtype; v_referrer_points integer; v_referred_points integer;
begin
 select o.client_id,o.status,o.total_fcfa into v_client,v_status,v_total from public.orders o where o.id=p_order_id;
 if not found or v_client is null or v_status<>'terminee' or coalesce(v_total,0)<=0 then return; end if;
 select coalesce(sum(p.amount_fcfa),0) into v_paid from public.payments p where p.order_id=p_order_id and p.status='confirme';
 if v_paid<v_total then return; end if;
 select r.* into v_referral from public.cyber_referrals r where r.referred_id=v_client and r.status='pending' for update;
 if not found then return; end if;
 select s.referrer_points,s.referred_points into v_referrer_points,v_referred_points from public.cyber_referral_settings s where s.singleton=true and s.enabled=true;
 if not found then return; end if;
 update public.cyber_referrals set status='rewarded',first_paid_order_id=p_order_id,rewarded_at=now() where id=v_referral.id and status='pending';
 if not found then return; end if;
 if coalesce(v_referrer_points,0)>0 then
  insert into public.cyber_loyalty_ledger(client_id,entry_type,points_delta,note) values(v_referral.referrer_id,'earn',v_referrer_points,'Bonus parrainage : votre filleul a terminé et payé sa première commande.');
 end if;
 if coalesce(v_referred_points,0)>0 then
  insert into public.cyber_loyalty_ledger(client_id,entry_type,points_delta,note) values(v_referral.referred_id,'earn',v_referred_points,'Bonus parrainage : bienvenue chez CYBER après votre première commande payée.');
 end if;
end $$;

create or replace function public.trigger_reward_cyber_referral_from_order()
returns trigger language plpgsql security definer set search_path=''
as $$ begin
 if new.status='terminee' and old.status is distinct from new.status then perform public.reward_cyber_referral_for_order(new.id); end if;
 return new;
end $$;
create or replace function public.trigger_reward_cyber_referral_from_payment()
returns trigger language plpgsql security definer set search_path=''
as $$ begin
 if new.status='confirme' and (tg_op='INSERT' or old.status is distinct from new.status) then perform public.reward_cyber_referral_for_order(new.order_id); end if;
 return new;
end $$;
drop trigger if exists cyber_referral_order_completed on public.orders;
create trigger cyber_referral_order_completed after update of status on public.orders for each row execute function public.trigger_reward_cyber_referral_from_order();
drop trigger if exists cyber_referral_payment_confirmed on public.payments;
create trigger cyber_referral_payment_confirmed after insert or update of status on public.payments for each row execute function public.trigger_reward_cyber_referral_from_payment();

revoke all on function public.get_my_cyber_referral_code() from public,anon,authenticated;
revoke all on function public.get_my_cyber_referral_summary() from public,anon,authenticated;
revoke all on function public.apply_cyber_referral_code(text) from public,anon,authenticated;
revoke all on function public.reward_cyber_referral_for_order(uuid) from public,anon,authenticated;
revoke all on function public.trigger_reward_cyber_referral_from_order() from public,anon,authenticated;
revoke all on function public.trigger_reward_cyber_referral_from_payment() from public,anon,authenticated;
grant execute on function public.get_my_cyber_referral_code() to authenticated;
grant execute on function public.get_my_cyber_referral_summary() to authenticated;
grant execute on function public.apply_cyber_referral_code(text) to authenticated;

update public.cyber_loyalty_settings set enabled=true,updated_at=now() where singleton=true;
insert into public.cyber_loyalty_rewards(title,description,points_cost,active)
select 'Bon d’achat de 500 FCFA','Demandez cette récompense. Elle sera validée par l’équipe CYBER avant utilisation.',10,true
where not exists(select 1 from public.cyber_loyalty_rewards where title='Bon d’achat de 500 FCFA');
