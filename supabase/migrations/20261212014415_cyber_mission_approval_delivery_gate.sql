-- Prevent delivery of orders that have linked missions awaiting review.
-- A linked mission must be approved by CYBER management before a deliverable
-- can be recorded or the order can be marked complete.

create or replace function public.cyber_submit_work_assignment(p_assignment_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_assignment public.cyber_work_assignments%rowtype;
  v_uid uuid := auth.uid();
  v_allowed boolean := false;
begin
  if v_uid is null then raise exception 'Connexion requise.'; end if;
  select * into v_assignment from public.cyber_work_assignments where id = p_assignment_id for update;
  if not found then raise exception 'Mission introuvable.'; end if;

  if v_assignment.collaborator_id is not null then
    select exists (select 1 from public.cyber_collaborators c where c.id = v_assignment.collaborator_id and c.auth_user_id = v_uid and c.active = true) into v_allowed;
  elsif v_assignment.official_location_id is not null then
    select exists (select 1 from public.cyber_official_locations l where l.id = v_assignment.official_location_id and l.auth_user_id = v_uid and l.active = true) into v_allowed;
  end if;

  if not v_allowed then raise exception 'Vous ne pouvez pas envoyer le compte rendu de cette mission.'; end if;
  if v_assignment.status not in ('assigned', 'in_progress', 'rejected') then raise exception 'Cette mission ne peut pas être soumise dans son état actuel.'; end if;

  update public.cyber_work_assignments
  set status = 'submitted', approved_by = null, approved_at = null, updated_at = now()
  where id = p_assignment_id;
  return true;
end;
$$;

revoke all on function public.cyber_submit_work_assignment(uuid) from public, anon;
grant execute on function public.cyber_submit_work_assignment(uuid) to authenticated;

create or replace function public.cyber_guard_assignment_review()
returns trigger language plpgsql security invoker
set search_path = public, pg_temp
as $$
begin
  if new.status in ('approved', 'rejected') and new.status is distinct from old.status then
    if old.status <> 'submitted' then raise exception 'Une mission doit être soumise avant validation ou refus.'; end if;
    if not public.is_admin() then raise exception 'Seule la direction peut valider ou refuser une mission.'; end if;
    if new.status = 'approved' then
      new.approved_by := coalesce(new.approved_by, auth.uid());
      new.approved_at := coalesce(new.approved_at, now());
    else
      new.approved_by := null;
      new.approved_at := null;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists cyber_guard_assignment_review on public.cyber_work_assignments;
create trigger cyber_guard_assignment_review before update of status on public.cyber_work_assignments
for each row execute function public.cyber_guard_assignment_review();

create or replace function public.cyber_guard_deliverable_assignment_approval()
returns trigger language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if new.kind = 'deliverable'
     and exists (select 1 from public.cyber_work_assignments a where a.order_id = new.order_id)
     and exists (select 1 from public.cyber_work_assignments a where a.order_id = new.order_id and a.status <> 'approved') then
    raise exception 'Livraison bloquée : la direction doit d’abord approuver toutes les missions liées à cette commande.';
  end if;
  return new;
end;
$$;

revoke all on function public.cyber_guard_deliverable_assignment_approval() from public, anon, authenticated;
drop trigger if exists cyber_guard_deliverable_assignment_approval on public.order_files;
create trigger cyber_guard_deliverable_assignment_approval before insert on public.order_files
for each row execute function public.cyber_guard_deliverable_assignment_approval();

create or replace function public.cyber_guard_order_completion_approval()
returns trigger language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if new.status = 'terminee' and new.status is distinct from old.status
     and exists (select 1 from public.cyber_work_assignments a where a.order_id = new.id) then
    if exists (select 1 from public.cyber_work_assignments a where a.order_id = new.id and a.status <> 'approved') then
      raise exception 'Commande non terminable : toutes les missions liées doivent être approuvées par la direction.';
    end if;
    if not exists (select 1 from public.order_files f where f.order_id = new.id and f.kind = 'deliverable') then
      raise exception 'Commande non terminable : ajoutez d’abord le document final.';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.cyber_guard_order_completion_approval() from public, anon, authenticated;
drop trigger if exists cyber_guard_order_completion_approval on public.orders;
create trigger cyber_guard_order_completion_approval before update of status on public.orders
for each row execute function public.cyber_guard_order_completion_approval();
