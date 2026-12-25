-- Add mission submission and management review notes.
alter table public.cyber_work_assignments
  add column if not exists submission_note text,
  add column if not exists review_note text,
  add column if not exists submitted_at timestamptz,
  add column if not exists reviewed_at timestamptz;

drop function if exists public.cyber_submit_work_assignment(uuid);

create or replace function public.cyber_submit_work_assignment(p_assignment_id uuid, p_submission_note text)
returns boolean language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_assignment public.cyber_work_assignments%rowtype;
  v_uid uuid := auth.uid();
  v_allowed boolean := false;
  v_note text := btrim(coalesce(p_submission_note, ''));
begin
  if v_uid is null then raise exception 'Connexion requise.'; end if;
  if length(v_note) < 5 or length(v_note) > 4000 then raise exception 'Le compte rendu doit contenir entre 5 et 4 000 caractères.'; end if;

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
  set status = 'submitted', submission_note = v_note, review_note = null,
      submitted_at = now(), reviewed_at = null, approved_by = null, approved_at = null, updated_at = now()
  where id = p_assignment_id;
  return true;
end;
$$;

revoke all on function public.cyber_submit_work_assignment(uuid, text) from public, anon;
grant execute on function public.cyber_submit_work_assignment(uuid, text) to authenticated;

create or replace function public.cyber_guard_assignment_review()
returns trigger language plpgsql security invoker
set search_path = public, pg_temp
as $$
begin
  if new.status in ('approved', 'rejected') and new.status is distinct from old.status then
    if old.status <> 'submitted' then raise exception 'Une mission doit être soumise avant validation ou refus.'; end if;
    if not public.is_admin() then raise exception 'Seule la direction peut valider ou refuser une mission.'; end if;
    new.reviewed_at := now();
    if new.status = 'approved' then
      new.approved_by := coalesce(new.approved_by, auth.uid());
      new.approved_at := coalesce(new.approved_at, now());
      new.review_note := nullif(btrim(new.review_note), '');
    else
      new.approved_by := null;
      new.approved_at := null;
      if length(btrim(coalesce(new.review_note, ''))) < 3 then raise exception 'Indiquez un motif de refus d’au moins 3 caractères.'; end if;
    end if;
  end if;
  return new;
end;
$$;
