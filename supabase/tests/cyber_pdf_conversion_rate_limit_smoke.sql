-- Verify the public PDF conversion quota is atomic and callable only by service_role.
DO $$
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.cyber_pdf_conversion_limits'::regclass) THEN
    RAISE EXCEPTION 'Quota table must have RLS enabled';
  END IF;
  IF has_table_privilege('anon', 'public.cyber_pdf_conversion_limits', 'SELECT')
     OR has_table_privilege('authenticated', 'public.cyber_pdf_conversion_limits', 'SELECT') THEN
    RAISE EXCEPTION 'Public roles must not read quota records';
  END IF;
  IF has_function_privilege('anon', 'public.consume_cyber_pdf_conversion_quota(text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.consume_cyber_pdf_conversion_quota(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Public roles must not call the quota RPC';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.consume_cyber_pdf_conversion_quota(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'service_role must be able to call the quota RPC';
  END IF;
END;
$$;

SET ROLE service_role;
DO $$
DECLARE
  v_allowed boolean;
  v_index integer;
  v_key text := repeat('a', 64);
BEGIN
  FOR v_index IN 1..5 LOOP
    SELECT q.allowed INTO v_allowed
    FROM public.consume_cyber_pdf_conversion_quota(v_key) q;
    IF NOT v_allowed THEN
      RAISE EXCEPTION 'Conversion quota unexpectedly blocked request %', v_index;
    END IF;
  END LOOP;

  SELECT q.allowed INTO v_allowed
  FROM public.consume_cyber_pdf_conversion_quota(v_key) q;
  IF v_allowed THEN
    RAISE EXCEPTION 'Sixth conversion should be blocked within the same hour';
  END IF;

  SELECT q.allowed INTO v_allowed
  FROM public.consume_cyber_pdf_conversion_quota(repeat('b', 64)) q;
  IF NOT v_allowed THEN
    RAISE EXCEPTION 'A separate IP hash should have an independent quota';
  END IF;
END;
$$;
RESET ROLE;

SELECT 'CYBER PDF conversion quota smoke tests passed' AS result;
