-- Allow NEXO GESTION to receive immediate complaint alerts through Supabase Realtime.
-- Idempotent because the publication may already contain this table.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'cyber_complaints'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.cyber_complaints;
  END IF;
END
$$;
