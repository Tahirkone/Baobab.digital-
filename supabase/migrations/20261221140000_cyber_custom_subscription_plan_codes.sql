-- Allow CYBER administrators to create custom subscription plan codes.
-- Existing plans and subscriptions are preserved.
alter table public.cyber_subscription_plans
  drop constraint if exists cyber_subscription_plans_code_check;

alter table public.cyber_subscription_plans
  add constraint cyber_subscription_plans_code_check
  check (code ~ '^[a-z][a-z0-9_]{1,39}$');
