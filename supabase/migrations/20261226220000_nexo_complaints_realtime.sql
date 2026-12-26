-- Allow NEXO GESTION to receive immediate complaint alerts through Supabase Realtime.
ALTER PUBLICATION supabase_realtime ADD TABLE public.cyber_complaints;
