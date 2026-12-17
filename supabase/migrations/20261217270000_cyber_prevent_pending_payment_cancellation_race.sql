-- Prevent cancellation/payment races: an order with a pending or confirmed
-- payment cannot be cancelled, and a cancelled order cannot receive a payment.

create or replace function public.cancel_order(oid uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_order_status text;
begin
  if auth.uid() is null then
    raise exception 'Connexion requise';
  end if;

  if length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Veuillez indiquer un motif d’annulation.';
  end if;

  -- Lock the order before checking payments. The payment guard takes the same
  -- lock, so cancellation and payment creation are serialized.
  select o.status
    into v_order_status
  from public.orders o
  where o.id = oid
    and o.client_id = auth.uid()
  for update;

  if not found or v_order_status not in ('nouvelle_demande', 'en_cours') then
    raise exception 'Cette commande ne peut plus être annulée.';
  end if;

  if exists (
    select 1
    from public.payments p
    where p.order_id = oid
      and p.status in ('non_confirme', 'confirme')
  ) then
    raise exception 'Un paiement est en cours ou déjà confirmé. Attendez le résultat du paiement ou contactez CYBER avant d’annuler.';
  end if;

  update public.orders
     set status = 'annulee',
         cancellation_reason = left(trim(p_reason), 500)
   where id = oid
     and client_id = auth.uid()
     and status in ('nouvelle_demande', 'en_cours');

  if not found then
    raise exception 'Cette commande ne peut plus être annulée.';
  end if;
end;
$function$;

-- Defense in depth for admin or internal status updates that bypass cancel_order.
create or replace function public.guard_cyber_order_cancellation_payment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.status = 'annulee' and old.status is distinct from new.status
     and exists (
       select 1
       from public.payments p
       where p.order_id = new.id
         and p.status in ('non_confirme', 'confirme')
     ) then
    raise exception 'Impossible d’annuler cette commande : un paiement est en cours ou confirmé.';
  end if;
  return new;
end;
$function$;

drop trigger if exists trg_guard_cyber_order_cancellation_payment on public.orders;
create trigger trg_guard_cyber_order_cancellation_payment
before update of status on public.orders
for each row
execute function public.guard_cyber_order_cancellation_payment();

-- Serialize payment creation/confirmation with order cancellation. If the
-- order is cancelled first, a later pending/confirmed payment is rejected.
create or replace function public.guard_cyber_payment_order_state()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_order_status text;
begin
  if new.order_id is null or new.status not in ('non_confirme', 'confirme') then
    return new;
  end if;

  select o.status
    into v_order_status
  from public.orders o
  where o.id = new.order_id
  for update;

  if not found then
    raise exception 'Commande introuvable pour ce paiement.';
  end if;

  if v_order_status = 'annulee' then
    raise exception 'Impossible de créer ou confirmer un paiement pour une commande annulée.';
  end if;

  return new;
end;
$function$;

drop trigger if exists trg_guard_cyber_payment_order_state on public.payments;
create trigger trg_guard_cyber_payment_order_state
before insert or update on public.payments
for each row
execute function public.guard_cyber_payment_order_state();

-- A quota is restored only when the cancelled order has no pending or confirmed
-- payment. Keep the usage row for audit; do not delete it.
create or replace function public.restore_cyber_quota_on_order_cancellation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.status = 'annulee'
     and old.status is distinct from new.status
     and not exists (
       select 1
       from public.payments p
       where p.order_id = new.id
         and p.status in ('non_confirme', 'confirme')
     ) then
    update public.cyber_service_usage u
       set reversed_at = now(),
           reversal_reason = 'order_cancelled'
     where u.reference_id like new.id::text || ':%'
       and u.client_id = new.client_id
       and u.reversed_at is null;
  end if;

  return new;
end;
$function$;

drop trigger if exists trg_restore_cyber_quota_on_order_cancellation on public.orders;
create trigger trg_restore_cyber_quota_on_order_cancellation
after update of status on public.orders
for each row
execute function public.restore_cyber_quota_on_order_cancellation();

revoke all on function public.guard_cyber_order_cancellation_payment() from public, anon, authenticated;
revoke all on function public.guard_cyber_payment_order_state() from public, anon, authenticated;
revoke all on function public.restore_cyber_quota_on_order_cancellation() from public, anon, authenticated;

revoke all on function public.cancel_order(uuid, text) from public, anon;
grant execute on function public.cancel_order(uuid, text) to authenticated;

comment on function public.cancel_order(uuid, text) is
  'Cancels only unpaid orders with no pending payment; locks the order to serialize cancellation against payment creation.';
