-- CYBER: catalogue de matériels informatiques physiques.
-- Stock et état restent facultatifs et sont modifiés manuellement depuis GESTION.
ALTER TABLE public.services
  DROP CONSTRAINT IF EXISTS services_kind_check,
  ADD CONSTRAINT services_kind_check CHECK (kind = ANY (ARRAY['prestation'::text, 'produit'::text, 'materiel'::text]));
ALTER TABLE public.services
  DROP CONSTRAINT IF EXISTS services_category_check,
  ADD CONSTRAINT services_category_check CHECK (category = ANY (ARRAY['secretariat_documents'::text, 'graphic_communication'::text, 'printing_reprography'::text, 'it_assistance'::text, 'materiel_informatique'::text]));
ALTER TABLE public.services
  ADD COLUMN IF NOT EXISTS stock_quantity integer NULL,
  ADD COLUMN IF NOT EXISTS condition text NULL;
ALTER TABLE public.services
  DROP CONSTRAINT IF EXISTS services_stock_quantity_check,
  ADD CONSTRAINT services_stock_quantity_check CHECK (stock_quantity IS NULL OR stock_quantity >= 0),
  DROP CONSTRAINT IF EXISTS services_condition_check,
  ADD CONSTRAINT services_condition_check CHECK (condition IS NULL OR condition = ANY (ARRAY['neuf'::text, 'occasion'::text]));
