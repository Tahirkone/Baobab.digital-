-- Minimal PostgreSQL schema fixture for validating the new CYBER migrations.
-- This is a disposable CI database, never the Supabase production database.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE SCHEMA IF NOT EXISTS storage;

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
  description text,
  total_fcfa integer NOT NULL DEFAULT 0,
  created_by text DEFAULT 'client',
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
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
  file_path text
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
GRANT SELECT ON public.orders, public.payments, public.order_files, public.messages,
  public.services, public.order_items TO authenticated;
GRANT SELECT, INSERT ON storage.objects TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.wallet_entries, public.expenses TO authenticated;

-- Legacy rows inserted before the new column/trigger exist.
INSERT INTO public.orders(id, client_id, status, total_fcfa, created_by) VALUES
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', '11111111-1111-4111-8111-111111111111', 'nouvelle_demande', 2200, 'client'),
  ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', '11111111-1111-4111-8111-111111111111', 'nouvelle_demande', 3300, 'client'),
  ('ffffffff-ffff-4fff-8fff-ffffffffffff', '33333333-3333-4333-8333-333333333333', 'nouvelle_demande', 4400, 'admin');

INSERT INTO public.payments(order_id, amount_fcfa, status)
VALUES ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 3300, 'non_confirme');
