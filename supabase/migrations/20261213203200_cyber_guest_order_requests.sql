-- Public guest order requests with private token-based tracking and uploads.
create table if not exists public.cyber_guest_order_requests (
 id uuid primary key default gen_random_uuid(), reference text not null unique,
 full_name text not null check(length(btrim(full_name)) between 2 and 120),
 phone text not null check(length(btrim(phone)) between 6 and 30),
 items jsonb not null check(jsonb_typeof(items)='array'), description text,
 delivery_method text not null check(delivery_method in ('digital','home','pickup')),
 delivery_city text, delivery_address text, delivery_instructions text,
 pickup_point_id uuid references public.cyber_pickup_points(id) on delete set null,
 delivery_fee_fcfa integer not null default 0 check(delivery_fee_fcfa>=0),
 files jsonb not null default '[]'::jsonb check(jsonb_typeof(files)='array'),
 status text not null default 'received' check(status in ('received','contacted','accepted','rejected','converted')),
 admin_note text, upload_token_hash text not null,
 converted_order_id uuid references public.orders(id) on delete set null,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists cyber_guest_order_requests_status_date_idx on public.cyber_guest_order_requests(status,created_at desc);
alter table public.cyber_guest_order_requests enable row level security;
drop policy if exists cyber_guest_order_requests_admin_all on public.cyber_guest_order_requests;
create policy cyber_guest_order_requests_admin_all on public.cyber_guest_order_requests for all to authenticated
 using((select public.is_admin())) with check((select public.is_admin()));
grant select,update on public.cyber_guest_order_requests to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('cyber-guest-order-files','cyber-guest-order-files',false,10485760,array['application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document','image/jpeg','image/png','image/webp','image/heic','image/heif','audio/webm','audio/mp4','audio/mpeg'])
on conflict(id) do update set public=false,file_size_limit=10485760,allowed_mime_types=excluded.allowed_mime_types;

create or replace function public.submit_cyber_guest_order(
 p_full_name text,p_phone text,p_items jsonb,p_description text default null,
 p_delivery_method text default 'digital',p_delivery_city text default null,
 p_delivery_address text default null,p_delivery_instructions text default null,p_pickup_point_id uuid default null
)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_name text:=btrim(coalesce(p_full_name,'')); v_phone text:=btrim(coalesce(p_phone,'')); v_digits text;
 v_settings public.app_settings%rowtype; v_fee integer:=0; v_city text; v_address text;
 v_snapshot jsonb; v_count integer; v_reference text; v_token text; v_request_id uuid;
begin
 if length(v_name)<2 or length(v_name)>120 then raise exception 'Nom complet invalide.'; end if;
 v_digits:=regexp_replace(v_phone,'[^0-9]','','g');
 if length(v_digits)<6 or length(v_digits)>15 then raise exception 'Numéro de téléphone invalide.'; end if;
 if jsonb_typeof(p_items) is distinct from 'array' then raise exception 'Panier invalide.'; end if;
 if jsonb_array_length(p_items)<1 or jsonb_array_length(p_items)>20 then raise exception 'Choisissez entre 1 et 20 services ou produits.'; end if;
 if exists(select 1 from jsonb_array_elements(p_items) x(value)
  where jsonb_typeof(value) is distinct from 'object'
   or case when coalesce(value->>'id','') ~ '^[1-9][0-9]{0,9}$' then (value->>'id')::numeric>2147483647 else true end
   or case when not(value ? 'qty') then false when jsonb_typeof(value->'qty')='number' and coalesce(value->>'qty','') ~ '^[0-9]{1,2}$' then (value->>'qty')::numeric not between 1 and 99 else true end
 ) then raise exception 'Un service ou une quantité est invalide.'; end if;
 select count(*) into v_count from jsonb_array_elements(p_items);
 if (select count(distinct(value->>'id')::integer) from jsonb_array_elements(p_items) x(value))<>v_count then raise exception 'Un service ne peut apparaître qu’une seule fois.'; end if;
 if exists(select 1 from jsonb_array_elements(p_items) x(value) left join public.services s on s.id=(value->>'id')::integer and s.active=true where s.id is null) then raise exception 'Un service sélectionné n’est plus disponible.'; end if;
 select * into v_settings from public.app_settings where id=1;
 if not found then raise exception 'Paramètres de livraison indisponibles.'; end if;
 if p_delivery_method='digital' then
  if not coalesce(v_settings.delivery_digital_enabled,true) then raise exception 'La livraison numérique est indisponible.'; end if;
  if p_delivery_city is not null or p_delivery_address is not null or p_pickup_point_id is not null then raise exception 'Informations de livraison non nécessaires.'; end if;
 elsif p_delivery_method='home' then
  if not coalesce(v_settings.delivery_home_enabled,false) then raise exception 'La livraison à domicile est indisponible.'; end if;
  if nullif(btrim(coalesce(p_delivery_city,'')),'') is null or length(btrim(coalesce(p_delivery_address,'')))<5 then raise exception 'Ville et adresse complète obligatoires.'; end if;
  if not exists(select 1 from unnest(coalesce(v_settings.delivery_home_cities,array[]::text[])) c where lower(btrim(c))=lower(btrim(p_delivery_city))) then raise exception 'Cette ville ne fait pas partie des zones desservies.'; end if;
  if p_pickup_point_id is not null then raise exception 'Point de retrait non applicable.'; end if;
  v_city:=btrim(p_delivery_city); v_address:=btrim(p_delivery_address); v_fee:=coalesce(v_settings.delivery_home_fee_fcfa,0);
 elsif p_delivery_method='pickup' then
  if not coalesce(v_settings.delivery_pickup_enabled,false) then raise exception 'Le retrait en point CYBER est indisponible.'; end if;
  if p_pickup_point_id is null then raise exception 'Choisissez un point de retrait.'; end if;
  select city,address into v_city,v_address from public.cyber_pickup_points where id=p_pickup_point_id and active=true;
  if not found then raise exception 'Ce point de retrait n’est plus disponible.'; end if;
  if p_delivery_city is not null or p_delivery_address is not null then raise exception 'Les informations du point sont définies par CYBER.'; end if;
 else raise exception 'Mode de livraison invalide.'; end if;
 if length(coalesce(p_delivery_instructions,''))>500 then raise exception 'Les consignes de livraison sont trop longues.'; end if;
 select jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'quantity',coalesce((x.value->>'qty')::integer,1))) into v_snapshot
 from jsonb_array_elements(p_items) x(value) join public.services s on s.id=(x.value->>'id')::integer and s.active=true;
 v_reference:='CYB-G-'||to_char(clock_timestamp(),'YYMMDDHH24MISSMS')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,5));
 v_token:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
 insert into public.cyber_guest_order_requests(reference,full_name,phone,items,description,delivery_method,delivery_city,delivery_address,delivery_instructions,pickup_point_id,delivery_fee_fcfa,upload_token_hash)
 values(v_reference,v_name,v_phone,v_snapshot,nullif(left(btrim(coalesce(p_description,'')),2000),''),p_delivery_method,v_city,v_address,nullif(btrim(coalesce(p_delivery_instructions,'')),''),case when p_delivery_method='pickup' then p_pickup_point_id else null end,v_fee,md5(v_token))
 returning id into v_request_id;
 return jsonb_build_object('id',v_request_id,'reference',v_reference,'upload_token',v_token);
end $$;

create or replace function public.can_upload_cyber_guest_order_file(p_request_id text,p_token text)
returns boolean language sql security definer set search_path=''
as $$ select exists(select 1 from public.cyber_guest_order_requests r where r.id::text=p_request_id and r.upload_token_hash=md5(coalesce(p_token,'')) and r.status='received'); $$;

create or replace function public.register_cyber_guest_order_file(p_request_id uuid,p_token text,p_path text,p_file_name text,p_mime_type text,p_size_bytes integer)
returns void language plpgsql security definer set search_path=''
as $$
declare v_files jsonb;
begin
 if not public.can_upload_cyber_guest_order_file(p_request_id::text,p_token) then raise exception 'Autorisation de dépôt invalide ou expirée.'; end if;
 if length(coalesce(p_file_name,''))<1 or length(p_file_name)>255 then raise exception 'Nom de fichier invalide.'; end if;
 if p_mime_type not in ('application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document','image/jpeg','image/png','image/webp','image/heic','image/heif','audio/webm','audio/mp4','audio/mpeg') then raise exception 'Type de fichier non autorisé.'; end if;
 if p_size_bytes is null or p_size_bytes<1 or p_size_bytes>10485760 then raise exception 'Fichier trop volumineux (10 Mo maximum).'; end if;
 if p_path not like 'guest/'||p_request_id::text||'/'||p_token||'/%' then raise exception 'Chemin de fichier invalide.'; end if;
 if not exists(select 1 from storage.objects o where o.bucket_id='cyber-guest-order-files' and o.name=p_path) then raise exception 'Fichier non trouvé dans le stockage.'; end if;
 select files into v_files from public.cyber_guest_order_requests where id=p_request_id for update;
 if jsonb_array_length(v_files)>=8 then raise exception 'Huit fichiers maximum par demande.'; end if;
 update public.cyber_guest_order_requests set files=files||jsonb_build_array(jsonb_build_object('path',p_path,'name',p_file_name,'mime',p_mime_type,'size',p_size_bytes)),updated_at=now() where id=p_request_id;
end $$;

create or replace function public.get_cyber_guest_order_status(p_reference text,p_token text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_row public.cyber_guest_order_requests%rowtype;
begin
 select * into v_row from public.cyber_guest_order_requests where reference=btrim(coalesce(p_reference,'')) and upload_token_hash=md5(coalesce(p_token,''));
 if not found then raise exception 'Référence ou code de suivi invalide.'; end if;
 return jsonb_build_object('reference',v_row.reference,'status',v_row.status,'admin_note',v_row.admin_note,'created_at',v_row.created_at);
end $$;

revoke all on function public.submit_cyber_guest_order(text,text,jsonb,text,text,text,text,text,uuid) from public,authenticated,anon;
revoke all on function public.can_upload_cyber_guest_order_file(text,text) from public,authenticated,anon;
revoke all on function public.register_cyber_guest_order_file(uuid,text,text,text,text,integer) from public,authenticated,anon;
revoke all on function public.get_cyber_guest_order_status(text,text) from public,authenticated,anon;
grant execute on function public.submit_cyber_guest_order(text,text,jsonb,text,text,text,text,text,uuid) to anon,authenticated;
grant execute on function public.can_upload_cyber_guest_order_file(text,text) to anon,authenticated;
grant execute on function public.register_cyber_guest_order_file(uuid,text,text,text,text,integer) to anon,authenticated;
grant execute on function public.get_cyber_guest_order_status(text,text) to anon,authenticated;

drop policy if exists cyber_guest_order_upload_insert on storage.objects;
create policy cyber_guest_order_upload_insert on storage.objects for insert to anon,authenticated
 with check(bucket_id='cyber-guest-order-files' and cardinality(storage.foldername(name))=3
  and (storage.foldername(name))[1]='guest'
  and public.can_upload_cyber_guest_order_file((storage.foldername(name))[2],(storage.foldername(name))[3]));
drop policy if exists cyber_guest_order_upload_admin_read on storage.objects;
create policy cyber_guest_order_upload_admin_read on storage.objects for select to authenticated
 using(bucket_id='cyber-guest-order-files' and (select public.is_admin()));
