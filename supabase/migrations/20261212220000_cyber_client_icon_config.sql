-- CYBER: icônes de l'application Client personnalisables depuis Gestion.
-- La lecture publique est déjà autorisée sur app_settings et les écritures sont
-- protégées par la politique administrateur existante.
ALTER TABLE public.app_settings
  ADD COLUMN IF NOT EXISTS client_icon_config jsonb NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN public.app_settings.client_icon_config IS
  'URLs des icônes personnalisables de CYBER CLIENT, administrées depuis CYBER GESTION';
