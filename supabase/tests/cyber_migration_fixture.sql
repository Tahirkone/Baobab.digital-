-- Minimal PostgreSQL schema fixture for validating the new CYBER migrations.
-- This is a disposable CI database, never the Supabase production database.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE service_role NOLOGIN BYPASSRLS; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE SCHEMA IF NOT EXISTS storage;

-- Minimal auth.users table for foreign-key compatibility with Supabase migrations.
CREATE TABLE auth.users (id uuid PRIMARY KEY);

CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

CREATE OR REPLACE FUNCTION storage.foldername(name text)
RETURNS text[]
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN strpos(name, '/') > 0
      THEN string_to_array(regexp_replace(name, '/[^/]*$', ''), '/')
    ELSE ARRAY[]::text[]
  END
$$;

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY,
  role text NOT NULL DEFAULT 'client'
);

CREATE TABLE public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number text NOT NULL DEFAULT ('TEST-' || gen_random_uuid()::text),
  client_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'nouvelle_demande',
  cancellation_reason text,
  description text,
  total_fcfa integer NOT NULL DEFAULT 0,
  price_finalized boolean NOT NULL DEFAULT false,
  delivery_method text NOT NULL DEFAULT 'digital',
  delivery_status text NOT NULL DEFAULT 'pending',
  delivery_fee_fcfa integer NOT NULL DEFAULT 0,
  created_by text DEFAULT 'client',
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.place_order_with_delivery(
  p_items jsonb, p_description text, p_delivery_method text,
  p_delivery_address text, p_delivery_city text, p_delivery_instructions text,
  p_pickup_point_id uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $
DECLARE v_order_id uuid;
BEGIN
  INSERT INTO public.orders(client_id, description, delivery_method)
  VALUES (auth.uid(), p_description, p_delivery_method)
  RETURNING id INTO v_order_id;
  RETURN v_order_id;
END;
$;

CREATE TABLE public.cyber_complaints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  client_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  subject text NOT NULL,
  details text NOT NULL,
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','urgent')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','investigating','resolved','closed')),
  resolution text,
  assigned_to uuid,
  created_by uuid,
  resolved_by uuid,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id),
  amount_fcfa integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'non_confirme',
  proof_path text,
  confirmed_by uuid,
  confirmed_at timestamptz,
  receipt_no text,
  provider text,
  provider_ref text,
  method text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.order_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id),
  file_name text,
  storage_path text NOT NULL,
  kind text NOT NULL
);

CREATE TABLE public.messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL,
  thread text NOT NULL,
  order_id uuid REFERENCES public.orders(id),
  body text,
  attachment_path text,
  audio_path text,
  file_name text,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE public.services (
  id integer PRIMARY KEY,
  name text,
  kind text,
  file_path text,
  active boolean NOT NULL DEFAULT true,
  indicative_price_fcfa integer
);


-- Service IDs used by the CYBER CV/letter quota mapping migration.
INSERT INTO public.services(id, name, kind, active, indicative_price_fcfa) VALUES
  (5, 'CV professionnel', 'prestation', true, 5000),
  (6, 'Lettre de motivation', 'prestation', true, 2000),
  (7, 'Lettre de demande de stage ou d’emploi', 'prestation', true, 2000);

CREATE TABLE public.cyber_cv_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.profiles(id),
  order_id uuid NOT NULL REFERENCES public.orders(id),
  template text NOT NULL CHECK (template IN ('classic','modern','student')),
  data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id),
  service_id integer NOT NULL REFERENCES public.services(id),
  name_snapshot text,
  quantity integer DEFAULT 1,
  unit_price_fcfa integer DEFAULT 0
);

CREATE TABLE public.wallet_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL,
  amount_fcfa integer NOT NULL,
  payment_id uuid,
  note text
);

CREATE TABLE public.expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  description text NOT NULL,
  amount_fcfa integer NOT NULL,
  expense_date date NOT NULL DEFAULT current_date
);

CREATE TABLE storage.objects (
  bucket_id text NOT NULL,
  name text NOT NULL,
  PRIMARY KEY (bucket_id, name)
);

ALTER TABLE public.wallet_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cyber_complaints ENABLE ROW LEVEL SECURITY;
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'admin'
  )
$$;

GRANT USAGE ON SCHEMA public, auth, storage TO anon, authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION storage.foldername(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated;
CREATE POLICY cyber_complaints_admin_all
ON public.cyber_complaints FOR ALL TO authenticated
USING (public.is_admin()) WITH CHECK (public.is_admin());
GRANT SELECT, INSERT, UPDATE ON public.cyber_complaints TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.orders, public.order_items TO authenticated;
GRANT SELECT ON public.payments, public.order_files, public.messages, public.services TO authenticated;
GRANT SELECT, INSERT ON storage.objects TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.wallet_entries, public.expenses TO authenticated;

-- Reproduce the relevant permissive production Storage policies. The migration
-- must remove the broad policies while preserving the dedicated proof reader.
CREATE POLICY cyber_order_files_read
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'order-files'
  AND (
    (SELECT public.is_admin())
    OR (storage.foldername(name))[1] = (SELECT auth.uid())::text
    OR EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id::text = (storage.foldername(storage.objects.name))[1]
        AND o.client_id = (SELECT auth.uid())
    )
  )
);

CREATE POLICY cyber_order_files_upload
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'order-files'
  AND (
    (SELECT public.is_admin())
    OR (storage.foldername(name))[1] = (SELECT auth.uid())::text
    OR EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id::text = (storage.foldername(storage.objects.name))[1]
        AND o.client_id = (SELECT auth.uid())
    )
  )
);

CREATE POLICY cyber_payment_proofs_read
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'proofs'
  AND (
    (SELECT public.is_admin())
    OR EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id::text = (storage.foldername(storage.objects.name))[1]
        AND o.client_id = (SELECT auth.uid())
    )
  )
);

CREATE POLICY s_priv_r
ON storage.objects FOR SELECT TO public
USING (
  bucket_id = ANY (ARRAY['order-files'::text, 'proofs'::text])
  AND (
    (SELECT public.is_admin())
    OR (storage.foldername(name))[1] = (SELECT auth.uid())::text
    OR EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id::text = (storage.foldername(objects.name))[1]
        AND o.client_id = (SELECT auth.uid())
        AND (
          NOT EXISTS (
            SELECT 1 FROM public.order_files f
            WHERE f.storage_path = objects.name AND f.kind = 'deliverable'
          )
          OR o.total_fcfa = 0
          OR EXISTS (
            SELECT 1 FROM public.payments p
            WHERE p.order_id = o.id AND p.status = 'confirme'
          )
        )
    )
  )
);

CREATE POLICY s_priv_w
ON storage.objects FOR INSERT TO public
WITH CHECK (
  bucket_id = ANY (ARRAY['order-files'::text, 'proofs'::text])
  AND (
    (SELECT public.is_admin())
    OR (storage.foldername(name))[1] = (SELECT auth.uid())::text
    OR EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id::text = (storage.foldername(objects.name))[1]
        AND o.client_id = (SELECT auth.uid())
    )
  )
);

CREATE POLICY s_prod_r
ON storage.objects FOR SELECT TO public
USING (
  bucket_id = 'products'
  AND (
    (SELECT public.is_admin())
    OR EXISTS (
      SELECT 1 FROM public.services s
      JOIN public.order_items i ON i.service_id = s.id
      JOIN public.orders o ON o.id = i.order_id
      WHERE s.file_path = s.name AND o.client_id = (SELECT auth.uid())
    )
  )
);

-- Legacy rows inserted before the new column/trigger exist.
INSERT INTO public.orders(id, client_id, status, total_fcfa, created_by) VALUES
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', '11111111-1111-4111-8111-111111111111', 'nouvelle_demande', 2200, 'client'),
  ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', '11111111-1111-4111-8111-111111111111', 'nouvelle_demande', 3300, 'client'),
  ('ffffffff-ffff-4fff-8fff-ffffffffffff', '33333333-3333-4333-8333-333333333333', 'nouvelle_demande', 4400, 'admin');

INSERT INTO public.payments(order_id, amount_fcfa, status)
VALUES ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 3300, 'non_confirme');
