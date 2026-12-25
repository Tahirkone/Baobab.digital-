-- Add unpublished draft subscription packs. Prices and quotas intentionally remain unset
-- until the business model and quota enforcement are finalized.
alter table public.cyber_subscription_plans
  drop constraint if exists cyber_subscription_plans_code_check;

alter table public.cyber_subscription_plans
  add constraint cyber_subscription_plans_code_check
  check (code = any (array['gratuit','basic','premium','etudiant','personnel','entrepreneur']::text[]));

insert into public.cyber_subscription_plans
  (code, name, description, price_fcfa, duration_days, active, published, sort_order)
values
  ('etudiant', 'Étudiant', 'Formule destinée aux étudiants. Tarif, durée et quotas à définir avant publication.', null, null, false, false, 3),
  ('personnel', 'Personnel', 'Formule destinée aux particuliers. Tarif, durée et quotas à définir avant publication.', null, null, false, false, 4),
  ('entrepreneur', 'Entrepreneur', 'Formule destinée aux entrepreneurs. Tarif, durée et quotas à définir avant publication.', null, null, false, false, 5)
on conflict (code) do nothing;
