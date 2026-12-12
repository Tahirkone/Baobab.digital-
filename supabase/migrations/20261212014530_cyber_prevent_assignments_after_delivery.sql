-- Do not attach a new mission to an order that has already been delivered.
create or replace function public.cyber_prevent_assignment_after_delivery()
returns trigger language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if new.order_id is not null and (
    exists (select 1 from public.orders o where o.id = new.order_id and o.status = 'terminee')
    or exists (select 1 from public.order_files f where f.order_id = new.order_id and f.kind = 'deliverable')
  ) then
    raise exception 'Impossible d’ajouter une mission à une commande déjà livrée ou terminée.';
  end if;
  return new;
end;
$$;

revoke all on function public.cyber_prevent_assignment_after_delivery() from public, anon, authenticated;
drop trigger if exists cyber_prevent_assignment_after_delivery on public.cyber_work_assignments;
create trigger cyber_prevent_assignment_after_delivery
before insert or update of order_id on public.cyber_work_assignments
for each row execute function public.cyber_prevent_assignment_after_delivery();
