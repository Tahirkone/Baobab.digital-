-- CYBER: allow a signed-in client to request a published subscription.
-- Payment is not collected here. GESTION must verify the mobile-money payment
-- before changing the pending subscription to active.
create or replace function public.request_cyber_subscription(p_plan_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_plan public.cyber_subscription_plans%rowtype;
  v_request_id uuid;
  v_existing_plan uuid;
begin
  if v_uid is null or not exists (
    select 1 from public.profiles p where p.id = v_uid and p.role = 'client'
  ) then
    raise exception 'Connectez-vous avec un compte client pour demander un abonnement.';
  end if;

  select * into v_plan
  from public.cyber_subscription_plans p
  where p.id = p_plan_id and p.active = true and p.published = true
  for share;

  if not found then
    raise exception 'Cette formule n’est plus disponible.';
  end if;
  if coalesce(v_plan.price_fcfa, 0) <= 0 or coalesce(v_plan.duration_days, 0) <= 0 then
    raise exception 'Le tarif ou la durée de cette formule n’est pas encore configuré.';
  end if;

  if exists (
    select 1 from public.cyber_subscriptions s
    where s.client_id = v_uid and s.status = 'active'
      and (s.ends_at is null or s.ends_at > now())
  ) then
    raise exception 'Vous avez déjà un abonnement actif. Contactez CYBER pour le modifier.';
  end if;

  select s.id,s.plan_id into v_request_id,v_existing_plan
  from public.cyber_subscriptions s
  where s.client_id = v_uid and s.status = 'pending'
  order by s.created_at desc
  limit 1;

  if v_request_id is not null then
    if v_existing_plan <> v_plan.id then
      raise exception 'Vous avez déjà une demande en attente. Contactez CYBER pour la modifier.';
    end if;
    return v_request_id;
  end if;

  insert into public.cyber_subscriptions(client_id,plan_id,status,price_paid_fcfa)
  values (v_uid,v_plan.id,'pending',0)
  returning id into v_request_id;

  return v_request_id;
end;
$$;

revoke all on function public.request_cyber_subscription(uuid) from public, anon;
grant execute on function public.request_cyber_subscription(uuid) to authenticated;
