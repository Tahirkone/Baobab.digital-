-- Automatically copy paid, digitally delivered order files into the client's private library.
-- The two triggers cover both event orders: delivery after payment, or payment after delivery.
create or replace function public.cyber_sync_paid_deliverables_to_library(p_order_id uuid)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  inserted_count integer := 0;
begin
  insert into public.cyber_personal_documents (
    owner_id, order_id, title, category, storage_path, mime_type, size_bytes, source
  )
  select
    o.client_id,
    o.id,
    left(coalesce(nullif(trim(f.file_name), ''), 'Document CYBER'), 180),
    case
      when lower(coalesce(s.name, i.name_snapshot, '')) like '%cv%'
        or lower(coalesce(s.name, i.name_snapshot, '')) like '%curriculum%' then 'cv'
      when lower(coalesce(s.name, i.name_snapshot, '')) like '%lettre%' then 'lettre'
      when lower(coalesce(s.name, i.name_snapshot, '')) like '%administratif%' then 'administratif'
      when lower(coalesce(s.name, i.name_snapshot, '')) like '%rapport%'
        or lower(coalesce(s.name, i.name_snapshot, '')) like '%exposé%' then 'rapport'
      when lower(coalesce(s.name, i.name_snapshot, '')) like '%diplôme%'
        or lower(coalesce(s.name, i.name_snapshot, '')) like '%attestation%' then 'diplome'
      else 'autre'
    end,
    f.storage_path,
    f.mime_type,
    coalesce(f.size_bytes, 0),
    'staff_delivery'
  from public.orders o
  join public.order_files f on f.order_id = o.id and f.kind = 'deliverable'
  left join lateral (
    select oi.service_id, oi.name_snapshot
    from public.order_items oi
    where oi.order_id = o.id
    order by oi.id
    limit 1
  ) i on true
  left join public.services s on s.id = i.service_id
  where o.id = p_order_id
    and o.client_id is not null
    and o.price_finalized = true
    and (
      o.total_fcfa = 0
      or exists (
        select 1 from public.payments p
        where p.order_id = o.id and p.status = 'confirme'
      )
    )
  on conflict (storage_path) do nothing;

  get diagnostics inserted_count = row_count;
  return inserted_count;
end;
$$;

-- Internal trigger helpers: these functions are not callable through the Data API.
create or replace function public.cyber_sync_library_after_deliverable_insert()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.kind = 'deliverable' then
    perform public.cyber_sync_paid_deliverables_to_library(new.order_id);
  end if;
  return new;
end;
$$;

create or replace function public.cyber_sync_library_after_payment_confirmation()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.status = 'confirme' and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    perform public.cyber_sync_paid_deliverables_to_library(new.order_id);
  end if;
  return new;
end;
$$;

drop trigger if exists cyber_library_after_deliverable_insert on public.order_files;
create trigger cyber_library_after_deliverable_insert
after insert on public.order_files
for each row
when (new.kind = 'deliverable')
execute function public.cyber_sync_library_after_deliverable_insert();

drop trigger if exists cyber_library_after_payment_confirmation on public.payments;
create trigger cyber_library_after_payment_confirmation
after insert or update of status on public.payments
for each row
execute function public.cyber_sync_library_after_payment_confirmation();

revoke all on function public.cyber_sync_paid_deliverables_to_library(uuid) from public, anon, authenticated;
revoke all on function public.cyber_sync_library_after_deliverable_insert() from public, anon, authenticated;
revoke all on function public.cyber_sync_library_after_payment_confirmation() from public, anon, authenticated;
