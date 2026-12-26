-- NEXO public reviews: explicit client consent and admin moderation.
alter table public.cyber_order_reviews
 add column if not exists consent_to_publish boolean not null default false,
 add column if not exists publication_status text not null default 'private' check(publication_status in ('private','pending','published','rejected')),
 add column if not exists published_at timestamptz,
 add column if not exists moderated_by uuid references auth.users(id);
drop function if exists public.submit_cyber_order_review(uuid,integer,text);
create or replace function public.submit_cyber_order_review(p_order_id uuid,p_rating integer,p_comment text default null,p_consent_to_publish boolean default false)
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
 insert into public.cyber_order_reviews(order_id,client_id,rating,comment,consent_to_publish,publication_status)
 values(p_order_id,v_uid,p_rating,v_comment,coalesce(p_consent_to_publish,false),case when coalesce(p_consent_to_publish,false) then 'pending' else 'private' end)
 returning id into v_review_id;
 return v_review_id;
exception when unique_violation then raise exception 'Vous avez déjà déposé un avis pour cette commande.';
end $$;
revoke all on function public.submit_cyber_order_review(uuid,integer,text,boolean) from public,anon,authenticated;
grant execute on function public.submit_cyber_order_review(uuid,integer,text,boolean) to authenticated;
create or replace function public.moderate_cyber_order_review(p_review_id uuid,p_decision text)
returns void language plpgsql security definer set search_path=''
as $$
begin
 if not coalesce((select public.is_admin()),false) then raise exception 'Accès administrateur requis.'; end if;
 if p_decision not in ('publish','reject') then raise exception 'Décision invalide.'; end if;
 update public.cyber_order_reviews set publication_status=case when p_decision='publish' then 'published' else 'rejected' end,
 published_at=case when p_decision='publish' then now() else null end,moderated_by=auth.uid()
 where id=p_review_id and (p_decision<>'publish' or consent_to_publish=true);
 if not found then raise exception 'Avis introuvable ou autorisation de publication absente.'; end if;
end $$;
revoke all on function public.moderate_cyber_order_review(uuid,text) from public,anon,authenticated;
grant execute on function public.moderate_cyber_order_review(uuid,text) to authenticated;
create or replace view public.cyber_public_order_reviews with (security_barrier=true,security_invoker=false) as
select id,rating,comment,published_at from public.cyber_order_reviews where publication_status='published' and consent_to_publish=true;
revoke all on public.cyber_public_order_reviews from public,authenticated;
grant select on public.cyber_public_order_reviews to anon,authenticated;
