\set ON_ERROR_STOP on
-- Exercises the exact autosave and order-attachment RPCs on a disposable DB.
INSERT INTO public.profiles(id, role) VALUES
 ('11111111-aaaa-4111-8111-111111111111','client'),
 ('22222222-bbbb-4222-8222-222222222222','client');

SELECT set_config('request.jwt.claim.sub','11111111-aaaa-4111-8111-111111111111',false);

DO $$
DECLARE
  v_id uuid;
  v_order uuid;
  v_data jsonb := '{"firstName":"Awa","lastName":"Test","jobTitle":"Assistante","_design":{"elements":[{"type":"text","text":"Titre"}]}}'::jsonb;
BEGIN
  v_id := public.save_cyber_cv_draft(NULL,'modern',v_data);
  IF NOT EXISTS (SELECT 1 FROM public.cyber_cv_drafts WHERE id=v_id AND client_id=auth.uid() AND order_id IS NULL) THEN
    RAISE EXCEPTION 'Le brouillon autonome ne s''est pas enregistré.';
  END IF;

  PERFORM public.save_cyber_cv_draft(v_id,'elegant',v_data);
  IF (SELECT template FROM public.cyber_cv_drafts WHERE id=v_id) <> 'elegant' THEN
    RAISE EXCEPTION 'La mise à jour du brouillon a échoué.';
  END IF;

  PERFORM set_config('request.jwt.claim.sub','22222222-bbbb-4222-8222-222222222222',false);
  BEGIN
    PERFORM public.save_cyber_cv_draft(v_id,'modern',v_data);
    RAISE EXCEPTION 'Un autre client a pu modifier ce brouillon.';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM = 'Un autre client a pu modifier ce brouillon.' THEN RAISE; END IF;
  END;

  PERFORM set_config('request.jwt.claim.sub','11111111-aaaa-4111-8111-111111111111',false);
  v_order := public.create_cyber_cv_order(5,'elegant',v_data);
  IF NOT EXISTS (SELECT 1 FROM public.cyber_cv_drafts WHERE id=v_id AND order_id=v_order) THEN
    RAISE EXCEPTION 'Le brouillon sauvegardé n''a pas été rattaché à la commande.';
  END IF;
  IF (SELECT count(*) FROM public.cyber_cv_drafts WHERE client_id=auth.uid()) <> 1 THEN
    RAISE EXCEPTION 'Une copie de brouillon inattendue a été créée.';
  END IF;
END;
$$;
