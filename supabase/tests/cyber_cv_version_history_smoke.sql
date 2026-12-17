\set ON_ERROR_STOP on
-- Exercises version creation, immutable snapshots, restoration and tenant isolation.
INSERT INTO public.profiles(id, role) VALUES
 ('33333333-aaaa-4333-8333-333333333333','client'),
 ('44444444-bbbb-4444-8444-444444444444','client');

SELECT set_config('request.jwt.claim.sub','33333333-aaaa-4333-8333-333333333333',false);

DO $$
DECLARE
  v_draft uuid;
  v_v1 uuid;
  v_v2 uuid;
  v_data jsonb := '{"firstName":"Awa","lastName":"Test","jobTitle":"Assistante"}'::jsonb;
BEGIN
  v_draft := public.save_cyber_cv_draft(NULL,'modern',v_data);
  v_v1 := public.create_cyber_cv_version(v_draft);

  PERFORM public.save_cyber_cv_draft(v_draft,'elegant',
    '{"firstName":"Awa","lastName":"Test","jobTitle":"Directrice"}'::jsonb);
  v_v2 := public.create_cyber_cv_version(v_draft);

  IF (SELECT count(*) FROM public.cyber_cv_versions WHERE draft_id=v_draft) <> 2 THEN
    RAISE EXCEPTION 'Les deux versions ne sont pas conservées.';
  END IF;

  PERFORM public.restore_cyber_cv_version(v_v1);
  IF (SELECT template FROM public.cyber_cv_drafts WHERE id=v_draft) <> 'modern'
     OR (SELECT data->>'jobTitle' FROM public.cyber_cv_drafts WHERE id=v_draft) <> 'Assistante' THEN
    RAISE EXCEPTION 'La restauration de la version initiale a échoué.';
  END IF;
  IF (SELECT count(*) FROM public.cyber_cv_versions WHERE draft_id=v_draft) <> 2 THEN
    RAISE EXCEPTION 'La restauration a supprimé des versions précédentes.';
  END IF;

  PERFORM set_config('request.jwt.claim.sub','44444444-bbbb-4444-8444-444444444444',false);
  BEGIN
    PERFORM public.restore_cyber_cv_version(v_v1);
    RAISE EXCEPTION 'Un autre client a pu restaurer cette version.';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM = 'Un autre client a pu restaurer cette version.' THEN RAISE; END IF;
  END;
END;
$$;
