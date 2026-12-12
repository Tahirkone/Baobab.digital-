-- Expose the administration's written resolution to the complaint's own client only.
-- The underlying cyber_complaints table remains admin-only through its existing RLS policy.
DROP FUNCTION IF EXISTS public.get_my_cyber_complaints();

CREATE FUNCTION public.get_my_cyber_complaints()
RETURNS TABLE (
  id uuid,
  order_id uuid,
  subject text,
  details text,
  priority text,
  status text,
  resolution text,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $get_complaints$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = v_uid AND p.role = 'client'
  ) THEN
    RAISE EXCEPTION 'Connexion client requise.';
  END IF;

  RETURN QUERY
  SELECT c.id, c.order_id, c.subject, c.details, c.priority, c.status, c.resolution, c.created_at
  FROM public.cyber_complaints c
  WHERE c.client_id = v_uid
  ORDER BY c.created_at DESC
  LIMIT 50;
END;
$get_complaints$;

REVOKE ALL ON FUNCTION public.get_my_cyber_complaints() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_cyber_complaints() TO authenticated;
