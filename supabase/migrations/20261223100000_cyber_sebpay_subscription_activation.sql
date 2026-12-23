-- SebPay checkout and automatic activation for NEXO subscriptions.
create table if not exists public.cyber_subscription_payments (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references public.cyber_subscriptions(id) on delete restrict,
  provider text not null default 'sebpay' check (provider = 'sebpay'),
  provider_ref text unique,
  external_reference text not null unique,
  amount_fcfa bigint not null check (amount_fcfa > 0),
  duration_days integer not null check (duration_days > 0),
  currency text not null default 'XOF' check (currency = 'XOF'),
  status text not null default 'pending' check (status in ('pending','confirmed','failed')),
  event_id text unique,
  created_at timestamptz not null default now(),
  confirmed_at timestamptz
);

create index if not exists cyber_subscription_payments_subscription_created_idx
  on public.cyber_subscription_payments(subscription_id, created_at desc);

alter table public.cyber_subscription_payments enable row level security;
revoke all on public.cyber_subscription_payments from anon, authenticated;
grant all on public.cyber_subscription_payments to service_role;

create or replace function public.confirm_cyber_subscription_payment(
  p_payment_id uuid,
  p_provider_ref text,
  p_event_id text
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.cyber_subscription_payments%rowtype;
  v_subscription public.cyber_subscriptions%rowtype;
begin
  if current_setting('request.jwt.claim.role', true) <> 'service_role' then
    raise exception 'Accès réservé au serveur.';
  end if;

  select * into v_payment
  from public.cyber_subscription_payments
  where id = p_payment_id and provider = 'sebpay'
  for update;
  if not found then raise exception 'Paiement introuvable.'; end if;
  if v_payment.provider_ref is distinct from p_provider_ref then
    raise exception 'La session SebPay ne correspond pas au paiement.';
  end if;
  if v_payment.status = 'confirmed' then return true; end if;
  if v_payment.status <> 'pending' then raise exception 'Paiement non activable.'; end if;

  select * into v_subscription
  from public.cyber_subscriptions
  where id = v_payment.subscription_id
  for update;
  if not found then raise exception 'Abonnement introuvable.'; end if;

  if exists (
    select 1 from public.cyber_subscriptions s
    where s.client_id = v_subscription.client_id
      and s.id <> v_subscription.id
      and s.status = 'active'
      and (s.ends_at is null or s.ends_at > now())
  ) then
    raise exception 'Un autre abonnement est déjà actif pour ce client.';
  end if;

  update public.cyber_subscriptions
  set status = 'active',
      price_paid_fcfa = v_payment.amount_fcfa,
      starts_at = now(),
      ends_at = now() + make_interval(days => v_payment.duration_days),
      payment_method = 'sebpay',
      payment_reference = v_payment.external_reference,
      updated_at = now()
  where id = v_subscription.id and status = 'pending';

  if not found and v_subscription.status <> 'active' then
    raise exception 'L’abonnement ne peut pas être activé dans son état actuel.';
  end if;

  update public.cyber_subscription_payments
  set status = 'confirmed', event_id = p_event_id, confirmed_at = now()
  where id = v_payment.id and status = 'pending';

  return true;
end;
$$;

revoke all on function public.confirm_cyber_subscription_payment(uuid,text,text) from public, anon, authenticated;
grant execute on function public.confirm_cyber_subscription_payment(uuid,text,text) to service_role;
