-- CYBER: two-person approval for wallet withdrawals.
-- Staging migration only. Do not apply to production before full integration tests.

create table if not exists public.wallet_withdrawal_requests (
  id uuid primary key default gen_random_uuid(),
  amount_fcfa integer not null check (amount_fcfa > 0),
  note text not null check (length(trim(note)) >= 3),
  requested_by uuid not null references public.profiles(id),
  status text not null default 'pending'
    check (status in ('pending', 'approved')),
  first_approved_by uuid references public.profiles(id),
  second_approved_by uuid references public.profiles(id),
  wallet_entry_id uuid unique references public.wallet_entries(id),
  created_at timestamptz not null default now(),
  approved_at timestamptz,
  constraint wallet_withdrawal_two_distinct_approvers
    check (
      second_approved_by is null
      or (first_approved_by is not null and second_approved_by <> first_approved_by)
    ),
  constraint wallet_withdrawal_completion_consistent
    check (
      (status = 'pending' and second_approved_by is null and wallet_entry_id is null and approved_at is null)
      or
      (status = 'approved' and first_approved_by is not null and second_approved_by is not null and wallet_entry_id is not null and approved_at is not null)
    )
);

alter table public.wallet_withdrawal_requests enable row level security;

drop policy if exists wallet_withdrawal_requests_admin_read on public.wallet_withdrawal_requests;
create policy wallet_withdrawal_requests_admin_read
  on public.wallet_withdrawal_requests
  for select to authenticated
  using ((select public.is_admin()));

revoke all on public.wallet_withdrawal_requests from anon, authenticated;
grant select on public.wallet_withdrawal_requests to authenticated;

-- Existing wallet history remains readable, but direct client-side debits are blocked.
drop policy if exists p_wallet on public.wallet_entries;
create policy wallet_entries_admin_read
  on public.wallet_entries
  for select to authenticated
  using ((select public.is_admin()));

revoke insert, update, delete on public.wallet_entries from anon, authenticated;
grant select on public.wallet_entries to authenticated;

create or replace function public.request_wallet_withdrawal(
  p_amount_fcfa integer,
  p_note text
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_balance bigint;
  v_pending bigint;
  v_id uuid;
begin
  if v_user is null or not public.is_admin() then
    raise exception 'Accès administrateur requis';
  end if;
  if p_amount_fcfa is null or p_amount_fcfa <= 0
     or length(trim(coalesce(p_note, ''))) < 3 then
    raise exception 'Montant ou motif invalide';
  end if;

  -- Serialize requests so two simultaneous requests cannot overspend the same balance.
  perform pg_catalog.pg_advisory_xact_lock(74192831);

  select coalesce(sum(case when kind = 'credit' then amount_fcfa else -amount_fcfa end), 0)
    into v_balance
    from public.wallet_entries;

  select coalesce(sum(amount_fcfa), 0)
    into v_pending
    from public.wallet_withdrawal_requests
   where status = 'pending';

  if p_amount_fcfa::bigint > v_balance - v_pending then
    raise exception 'Solde disponible insuffisant';
  end if;

  insert into public.wallet_withdrawal_requests(amount_fcfa, note, requested_by)
  values (p_amount_fcfa, left(trim(p_note), 500), v_user)
  returning id into v_id;

  return v_id;
end;
$$;

create or replace function public.approve_wallet_withdrawal(
  p_request_id uuid
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_request public.wallet_withdrawal_requests%rowtype;
  v_entry_id uuid;
begin
  if v_user is null or not public.is_admin() then
    raise exception 'Accès administrateur requis';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(74192831);

  select * into v_request
    from public.wallet_withdrawal_requests
   where id = p_request_id
   for update;

  if not found then
    raise exception 'Demande de retrait introuvable';
  end if;
  if v_request.status <> 'pending' then
    raise exception 'Cette demande a déjà été traitée';
  end if;

  if v_request.first_approved_by is null then
    update public.wallet_withdrawal_requests
       set first_approved_by = v_user
     where id = p_request_id;
    return 'first_approval_recorded';
  end if;

  if v_request.first_approved_by = v_user then
    raise exception 'La deuxième validation doit venir de l’autre PDG';
  end if;

  insert into public.wallet_entries(kind, amount_fcfa, note)
  values ('retrait', v_request.amount_fcfa, v_request.note)
  returning id into v_entry_id;

  update public.wallet_withdrawal_requests
     set second_approved_by = v_user,
         wallet_entry_id = v_entry_id,
         status = 'approved',
         approved_at = pg_catalog.now()
   where id = p_request_id;

  return 'withdrawal_approved';
end;
$$;

revoke all on function public.request_wallet_withdrawal(integer, text) from public, anon;
revoke all on function public.approve_wallet_withdrawal(uuid) from public, anon;
grant execute on function public.request_wallet_withdrawal(integer, text) to authenticated;
grant execute on function public.approve_wallet_withdrawal(uuid) to authenticated;
