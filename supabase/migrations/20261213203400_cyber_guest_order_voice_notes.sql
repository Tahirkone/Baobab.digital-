-- Add secure voice-note formats to guest request attachments.
update storage.buckets set allowed_mime_types=array[
'application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
'image/jpeg','image/png','image/webp','image/heic','image/heif','audio/webm','audio/mp4','audio/mpeg'
] where id='cyber-guest-order-files';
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
