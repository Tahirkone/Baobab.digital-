alter table public.cyber_cv_drafts alter column order_id drop not null;
alter table public.cyber_cv_drafts drop constraint if exists cyber_cv_drafts_template_check;
alter table public.cyber_cv_drafts add constraint cyber_cv_drafts_template_check
 check (template in ('classic','modern','student','minimal','elegant','creative','executive','compact','sidebar','academic'));
create index if not exists cyber_cv_drafts_client_updated_idx on public.cyber_cv_drafts(client_id,updated_at desc);

create or replace function public.save_cyber_cv_draft(p_draft_id uuid,p_template text,p_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_id uuid;
begin
 if v_uid is null or not exists(select 1 from public.profiles p where p.id=v_uid and p.role='client') then raise exception 'Connexion client requise.'; end if;
 if p_template not in ('classic','modern','student','minimal','elegant','creative','executive','compact','sidebar','academic') then raise exception 'Modèle de CV invalide.'; end if;
 if jsonb_typeof(p_data) is distinct from 'object' or length(p_data::text)>50000 then raise exception 'Les informations du CV sont invalides ou trop longues.'; end if;
 if exists(select 1 from jsonb_each_text(p_data) e where length(e.value)>12000) then raise exception 'Un champ du CV est trop long.'; end if;
 if p_draft_id is null then
  insert into public.cyber_cv_drafts(client_id,order_id,template,data) values(v_uid,null,p_template,p_data) returning id into v_id;
 else
  update public.cyber_cv_drafts set template=p_template,data=p_data,updated_at=now()
   where id=p_draft_id and client_id=v_uid and order_id is null returning id into v_id;
  if v_id is null then raise exception 'Brouillon introuvable ou accès refusé.'; end if;
 end if;
 return v_id;
end; $$;
revoke all on function public.save_cyber_cv_draft(uuid,text,jsonb) from public,anon;
grant execute on function public.save_cyber_cv_draft(uuid,text,jsonb) to authenticated;

create or replace function public.create_cyber_cv_order(p_service_id integer,p_template text,p_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_uid uuid:=auth.uid(); v_order_id uuid; v_draft_id uuid;
begin
 if v_uid is null or not exists(select 1 from public.profiles p where p.id=v_uid and p.role='client') then raise exception 'Connexion client requise.'; end if;
 if p_template not in ('classic','modern','student','minimal','elegant','creative','executive','compact','sidebar','academic') then raise exception 'Modèle de CV invalide.'; end if;
 if jsonb_typeof(p_data) is distinct from 'object' or length(p_data::text)>50000 then raise exception 'Les informations du CV sont invalides ou trop longues.'; end if;
 if length(trim(coalesce(p_data->>'firstName','')))<1 or length(trim(coalesce(p_data->>'lastName','')))<1 or length(trim(coalesce(p_data->>'jobTitle','')))<2 then raise exception 'Renseignez au minimum le nom, le prénom et le poste recherché.'; end if;
 if exists(select 1 from jsonb_each_text(p_data) e where length(e.value)>12000) then raise exception 'Un champ du CV est trop long.'; end if;
 if not exists(select 1 from public.services s where s.id=p_service_id and s.active=true and s.kind='prestation' and s.name ilike '%cv%') then raise exception 'La prestation de création de CV est indisponible.'; end if;
 v_order_id:=public.place_order_with_delivery(jsonb_build_array(jsonb_build_object('id',p_service_id,'qty',1)),'Création automatique de CV — modèle '||p_template,'digital',null,null,null,null);
 update public.orders set total_fcfa=0,price_finalized=false,updated_at=now() where id=v_order_id and client_id=v_uid;
 select d.id into v_draft_id from public.cyber_cv_drafts d where d.client_id=v_uid and d.order_id is null and d.data=p_data order by d.updated_at desc limit 1;
 if v_draft_id is not null then update public.cyber_cv_drafts set order_id=v_order_id,updated_at=now() where id=v_draft_id and client_id=v_uid;
 else insert into public.cyber_cv_drafts(client_id,order_id,template,data) values(v_uid,v_order_id,p_template,p_data); end if;
 return v_order_id;
end; $$;
revoke all on function public.create_cyber_cv_order(integer,text,jsonb) from public,anon;
grant execute on function public.create_cyber_cv_order(integer,text,jsonb) to authenticated;
