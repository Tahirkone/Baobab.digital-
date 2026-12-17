-- Client document revision requests reuse the existing order and payment lifecycle.
create table if not exists public.cyber_document_revision_requests (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  document_id uuid null references public.cyber_personal_documents(id) on delete set null,
  order_id uuid not null unique references public.orders(id) on delete cascade,
  reason text not null check (char_length(trim(reason)) between 3 and 1500),
  status text not null default 'requested'
    check (status in ('requested', 'in_progress', 'completed', 'cancelled')),
  delivered_document_id uuid null references public.cyber_personal_documents(id) on delete set null,
  created_at timestamptz not null default now(),
  completed_at timestamptz null
);

create index if not exists cyber_document_revision_requests_owner_created_idx
  on public.cyber_document_revision_requests(owner_id, created_at desc);
create unique index if not exists cyber_document_revision_requests_one_open_per_document
  on public.cyber_document_revision_requests(document_id)
  where document_id is not null and status in ('requested', 'in_progress');

alter table public.cyber_document_revision_requests enable row level security;

drop policy if exists cyber_document_revision_requests_read on public.cyber_document_revision_requests;
create policy cyber_document_revision_requests_read
  on public.cyber_document_revision_requests
  for select to authenticated
  using (owner_id = auth.uid() or public.is_admin());

drop policy if exists cyber_document_revision_requests_admin_update on public.cyber_document_revision_requests;
create policy cyber_document_revision_requests_admin_update
  on public.cyber_document_revision_requests
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

revoke all on public.cyber_document_revision_requests from anon;
revoke insert, delete on public.cyber_document_revision_requests from authenticated;
grant select, update on public.cyber_document_revision_requests to authenticated;

create or replace function public.request_cyber_document_revision(
  p_document_id uuid,
  p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_document public.cyber_personal_documents%rowtype;
  v_order_id uuid;
  v_reason text := trim(coalesce(p_reason, ''));
begin
  if auth.uid() is null then
    raise exception 'Connexion requise';
  end if;
  if p_document_id is null or char_length(v_reason) < 3 or char_length(v_reason) > 1500 then
    raise exception 'Précisez la modification souhaitée (3 à 1 500 caractères).';
  end if;

  select * into v_document
  from public.cyber_personal_documents
  where id = p_document_id
    and owner_id = auth.uid()
    and source in ('staff_delivery', 'imported');

  if not found then
    raise exception 'Ce document ne peut pas faire l’objet d’une demande de modification.';
  end if;

  if v_document.source = 'staff_delivery' and v_document.order_id is not null
     and not exists (
       select 1 from public.orders o
       where o.id = v_document.order_id
         and (
           (o.total_fcfa = 0 and o.price_finalized = true)
           or exists (select 1 from public.payments p where p.order_id = o.id and p.status = 'confirme')
         )
     ) then
    raise exception 'La demande de modification sera disponible après confirmation du paiement initial.';
  end if;

  if exists (
    select 1 from public.cyber_document_revision_requests r
    where r.document_id = v_document.id and r.status in ('requested', 'in_progress')
  ) then
    raise exception 'Une demande de modification est déjà en cours pour ce document.';
  end if;

  insert into public.orders (
    client_id, description, total_fcfa, delivery_method, delivery_status
  ) values (
    auth.uid(),
    left(
      'DEMANDE DE MODIFICATION DU DOCUMENT' || E'\nDocument : ' || v_document.title ||
      E'\nRéférence du document : ' || v_document.id::text ||
      E'\nMotif demandé : ' || v_reason,
      2000
    ),
    0, 'digital', 'non_requise'
  )
  returning id into v_order_id;

  insert into public.order_items(order_id, service_id, name_snapshot, unit_price_fcfa, quantity)
  values (v_order_id, null, 'Modification de document', 0, 1);

  insert into public.cyber_document_revision_requests(owner_id, document_id, order_id, reason)
  values (auth.uid(), v_document.id, v_order_id, v_reason);

  return v_order_id;
end;
$function$;

revoke all on function public.request_cyber_document_revision(uuid, text) from public;
grant execute on function public.request_cyber_document_revision(uuid, text) to authenticated;
