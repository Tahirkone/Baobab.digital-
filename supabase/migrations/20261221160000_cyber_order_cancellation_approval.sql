-- Client cancellation requests for CYBER-managed work.
create table if not exists public.cyber_order_cancellation_requests (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  client_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check (char_length(trim(reason)) between 3 and 500),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  admin_note text,
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint cyber_order_cancellation_requests_order_unique unique(order_id)
);
alter table public.cyber_order_cancellation_requests enable row level security;
drop policy if exists "client reads own cancellation requests" on public.cyber_order_cancellation_requests;
create policy "client reads own cancellation requests"
on public.cyber_order_cancellation_requests for select to authenticated
using (client_id = (select auth.uid()));
drop policy if exists "admin reads cancellation requests" on public.cyber_order_cancellation_requests;
create policy "admin reads cancellation requests"
on public.cyber_order_cancellation_requests for select to authenticated
using (public.is_admin());
revoke all on public.cyber_order_cancellation_requests from anon, authenticated;
grant select on public.cyber_order_cancellation_requests to authenticated;

create or replace function public.request_order_cancellation(p_order_id uuid, p_reason text)
returns uuid
language plpgsql security definer set search_path = ''
as $function$
declare v_client_id uuid; v_status text; v_pay_exists boolean; v_request_id uuid;
begin
  if auth.uid() is null then raise exception 'Connexion requise'; end if;
  if char_length(trim(coalesce(p_reason,''))) not between 3 and 500 then
    raise exception 'Veuillez indiquer un motif de 3 à 500 caractères.';
  end if;
  select o.client_id,o.status into v_client_id,v_status
  from public.orders o where o.id=p_order_id for update;
  if not found or v_client_id <> auth.uid() then raise exception 'Commande introuvable.'; end if;
  if v_status not in ('nouvelle_demande','en_cours') then raise exception 'Cette commande ne peut plus être annulée.'; end if;
  if exists(select 1 from public.payments p where p.order_id=p_order_id and p.status in ('non_confirme','confirme')) then
    raise exception 'Un paiement est en cours ou déjà confirmé. Contactez CYBER.';
  end if;
  if exists(select 1 from public.cyber_order_cancellation_requests r where r.order_id=p_order_id and r.status='pending') then
    raise exception 'Une demande d’annulation est déjà en attente.';
  end if;
  insert into public.cyber_order_cancellation_requests(order_id,client_id,reason)
  values(p_order_id,auth.uid(),left(trim(p_reason),500))
  on conflict(order_id) do update set reason=excluded.reason,status='pending',admin_note=null,reviewed_by=null,reviewed_at=null,updated_at=now()
  where public.cyber_order_cancellation_requests.status='rejected'
  returning id into v_request_id;
  if v_request_id is null then raise exception 'Une demande d’annulation existe déjà pour cette commande.'; end if;
  return v_request_id;
end;
$function$;

create or replace function public.review_order_cancellation(p_request_id uuid,p_decision text,p_admin_note text default null)
returns void
language plpgsql security definer set search_path = ''
as $function$
declare v_order_id uuid; v_status text; v_client_id uuid;
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'Accès administrateur requis.'; end if;
  if p_decision not in ('approved','rejected') then raise exception 'Décision invalide.'; end if;
  select r.order_id,r.status,r.client_id into v_order_id,v_status,v_client_id
  from public.cyber_order_cancellation_requests r where r.id=p_request_id for update;
  if not found or v_status <> 'pending' then raise exception 'Cette demande a déjà été traitée ou est introuvable.'; end if;
  perform 1 from public.orders o where o.id=v_order_id and o.client_id=v_client_id for update;
  if not found then raise exception 'Commande introuvable.'; end if;
  if p_decision='approved' then
    if exists(select 1 from public.payments p where p.order_id=v_order_id and p.status in ('non_confirme','confirme')) then
      raise exception 'Impossible d’accepter : un paiement est en cours ou confirmé. La commande reste active.';
    end if;
    update public.orders set status='annulee', cancellation_reason='Demande client acceptée : ' || left(trim(coalesce((select r.reason from public.cyber_order_cancellation_requests r where r.id=p_request_id),'')),500), updated_at=now()
    where id=v_order_id and status in ('nouvelle_demande','en_cours');
    if not found then raise exception 'La commande ne peut plus être annulée.'; end if;
  end if;
  update public.cyber_order_cancellation_requests
  set status=p_decision,admin_note=nullif(left(trim(coalesce(p_admin_note,'')),500),''),reviewed_by=auth.uid(),reviewed_at=now(),updated_at=now()
  where id=p_request_id;
end;
$function$;
revoke all on function public.request_order_cancellation(uuid,text) from public,anon;
grant execute on function public.request_order_cancellation(uuid,text) to authenticated;
revoke all on function public.review_order_cancellation(uuid,text,text) from public,anon;
grant execute on function public.review_order_cancellation(uuid,text,text) to authenticated;
