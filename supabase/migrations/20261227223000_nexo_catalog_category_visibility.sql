ALTER TABLE public.app_settings
  ADD COLUMN IF NOT EXISTS hidden_catalog_categories text[] NOT NULL
  DEFAULT ARRAY['it_assistance', 'materiel_informatique']::text[];

UPDATE public.app_settings
SET hidden_catalog_categories = ARRAY['it_assistance', 'materiel_informatique']::text[]
WHERE id = 1
  AND (hidden_catalog_categories IS NULL OR cardinality(hidden_catalog_categories) = 0);
