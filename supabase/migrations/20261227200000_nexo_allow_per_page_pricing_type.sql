-- Allow the new per-page pricing mode while preserving the existing modes.
alter table public.services
  drop constraint if exists services_pricing_type_check;

alter table public.services
  add constraint services_pricing_type_check
  check (pricing_type = any (array['fixed'::text, 'from'::text, 'admin'::text, 'per_page'::text]));

comment on column public.services.pricing_type is
  'fixed: direct unit price; per_page: direct price multiplied by requested page count; from/admin: administrator confirms the final price.';
