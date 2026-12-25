-- Configuration des rubriques d'accueil CYBER CLIENT.
ALTER TABLE public.app_settings
  ADD COLUMN IF NOT EXISTS show_popular_services boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS popular_services_mode text NOT NULL DEFAULT 'automatic',
  ADD COLUMN IF NOT EXISTS popular_service_ids bigint[] NOT NULL DEFAULT '{}'::bigint[],
  ADD COLUMN IF NOT EXISTS show_hardware_section boolean NOT NULL DEFAULT true;

ALTER TABLE public.app_settings
  DROP CONSTRAINT IF EXISTS app_settings_popular_services_mode_check,
  ADD CONSTRAINT app_settings_popular_services_mode_check
    CHECK (popular_services_mode IN ('automatic', 'manual'));
