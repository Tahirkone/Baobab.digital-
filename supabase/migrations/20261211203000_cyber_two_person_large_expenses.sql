-- CYBER: two-person approval for expenses at or above 25,000 FCFA.
-- Staging migration only. Existing expense history is preserved.

create table if not exists public.expense_approval_requests (
  id uuid primary key default gen_random_uuid(),
  description text not null check (length(trim(description)) >= 3),
  amount_fcfa integer not null check (amount_fcfa >= 25000),
  expense_date date not null default current_date,
  requested_by uuid not null references public.profiles(id),
  status text not null default 'pending' check (status in ('pending', 'approved')),
  first_approved_by uuid references public.profiles(id),
  second_approved_by uuid references public.profiles(id),
  expense_id uuid unique references public.expenses(id),
  created_at timestamptz not null default now(),
  approved_at timestamptz,
  constraint expense_approval_two_distinct_approvers
    check (second_approved_by is null or
      (first_approved_by is not null and second_approved_by <> first_approved_by)),
  constraint expense_approval_completion_consistent
    check (
      (status = 'pending' and second_approved_by is null and expense_id is null and approved_at is null)
      or
      (status = 'approved' and first_approved_by is not null and second_approved_by is not null
        and expense_id is not null and approved_at is not null)
    )
);

alter table public.expense_approval_requests enable row level security;

drop policy if exists expense_approval_requests_admin_read on public.expense_approval_requests;
create policy expense_approval_requests_admin_read
  on public.expense_approval_requests for select to authenticated
  using ((select public.is_admin()));

revoke all on public.expense_approval_requests from anon, authenticated;
grant select on public.expense_approval_requests to authenticated;

-- Replace the previous all-actions policy with explicit admin access.
-- Small expenses remain immediate; amounts >= 25,000 must use the approval RPC.
drop policy if exists p_exp on public.expenses;
drop policy if exists expenses_admin_read on public.expenses;
drop policy if exists expenses_admin_insert_small on public.expenses;
drop policy if exists expenses_admin_update on public.expenses;
drop policy if exists expenses_admin_delete on public.expenses;

create policy expenses_admin_read
  on public.expenses for select to authenticated
  using ((select public.is_admin()));

create policy expenses_admin_insert_small
  on public.expenses for insert to authenticated
  with check (
    (select public.is_admin())
    and amount_fcfa > 0
    and amount_fcfa < 25000
  );

-- Prevent editing a small expense into a large one without the two-PDG workflow.
-- Existing large entries remain visible but cannot be edited through direct client writes.
create policy expenses_admin_update_small
  on public.expenses for update to authenticated
  using ((select public.is_admin()) and amount_fcfa > 0 and amount_fcfa < 25000)
  with check ((select public.is_admin()) and amount_fcfa > 0 and amount_fcfa < 25000);

-- Keep approved large expenses in the ledger; do not allow direct deletion.
create policy expenses_admin_delete_small
  on public.expenses for delete to authenticated
  using ((select public.is_admin()) and amount_fcfa > 0 and amount_fcfa < 25000);

revoke insert, update, delete on public.expenses from anon;
grant select, insert, update, delete on public.expenses to authenticated;

create or replace function public.request_expense_approval(
  p_description text,
  p_amount_fcfa integer,
  p_expense_date date default current_date
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_id uuid;
begin
  if v_user is null or not public.is_admin() then
    raise exception 'Accès administrateur requis';
  end if;
  if p_amount_fcfa is null or p_amount_fcfa < 25000
     or length(trim(coalesce(p_description, ''))) < 3 then
    raise exception 'Une dépense à valider doit être de 25 000 FCFA minimum et avoir une description valide';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(74192832);

  insert into public.expense_approval_requests(
    description, amount_fcfa, expense_date, requested_by
  )
  values (
    left(trim(p_description), 500),
    p_amount_fcfa,
    coalesce(p_expense_date, current_date),
    v_user
  )
  returning id into v_id;

  return v_id;
end;
$$;

create or replace function public.approve_expense_request(
  p_request_id uuid
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_request public.expense_approval_requests%rowtype;
  v_expense_id uuid;
begin
  if v_user is null or not public.is_admin() then
    raise exception 'Accès administrateur requis';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(74192832);

  select * into v_request
    from public.expense_approval_requests
   where id = p_request_id
   for update;

  if not found then
    raise exception 'Demande de dépense introuvable';
  end if;
  if v_request.status <> 'pending' then
    raise exception 'Cette demande a déjà été traitée';
  end if;

  if v_request.first_approved_by is null then
    update public.expense_approval_requests
       set first_approved_by = v_user
     where id = p_request_id;
    return 'first_approval_recorded';
  end if;

  if v_request.first_approved_by = v_user then
    raise exception 'La deuxième validation doit venir de l’autre PDG';
  end if;

  insert into public.expenses(description, amount_fcfa, expense_date)
  values (v_request.description, v_request.amount_fcfa, v_request.expense_date)
  returning id into v_expense_id;

  update public.expense_approval_requests
     set second_approved_by = v_user,
         expense_id = v_expense_id,
         status = 'approved',
         approved_at = pg_catalog.now()
   where id = p_request_id;

  return 'expense_approved';
end;
$$;

revoke all on function public.request_expense_approval(text, integer, date) from public, anon;
revoke all on function public.approve_expense_request(uuid) from public, anon;
grant execute on function public.request_expense_approval(text, integer, date) to authenticated;
grant execute on function public.approve_expense_request(uuid) to authenticated;
