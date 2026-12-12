-- Client complaint intake: ownership, validation, and admin access.
-- Reuse the two client profiles, two administrator profiles and orders
-- already seeded by cyber_migration_smoke.sql. No duplicate test identities.


SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);

SELECT public.submit_cyber_complaint(
  'Problème de commande',
  'Je souhaite signaler un problème sur ma commande.',
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
);

DO $$
DECLARE
  v_count integer;
BEGIN
  SELECT count(*) INTO v_count FROM public.get_my_cyber_complaints();
  IF v_count <> 1 THEN RAISE EXCEPTION 'Client RPC must return only their own complaint'; END IF;

  SELECT count(*) INTO v_count FROM public.cyber_complaints;
  IF v_count <> 0 THEN RAISE EXCEPTION 'Client must not read the administrative complaint table directly'; END IF;

  BEGIN
    PERFORM public.submit_cyber_complaint(
      'Commande étrangère',
      'Cette commande appartient à un autre client.',
      '99999999-9999-4999-8999-999999999999'
    );
    RAISE EXCEPTION 'TEST_FAILURE: client submitted a complaint for another client order';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'La commande sélectionnée ne vous appartient pas%' THEN RAISE; END IF;
  END;

  BEGIN
    INSERT INTO public.cyber_complaints(client_id, subject, details)
    VALUES ('11111111-1111-4111-8111-111111111111', 'Insertion directe', 'Tentative sans RPC sécurisée.');
    RAISE EXCEPTION 'TEST_FAILURE: direct client complaint insert was accepted';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END;
$$;

RESET ROLE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', false);
DO $$
DECLARE
  v_count integer;
BEGIN
  SELECT count(*) INTO v_count FROM public.cyber_complaints;
  IF v_count <> 1 THEN RAISE EXCEPTION 'Administrator must retain access to all complaints'; END IF;
END;
$$;
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', false);
UPDATE public.cyber_complaints
SET status = 'resolved', resolution = 'Votre demande a été traitée.'
WHERE client_id = '11111111-1111-4111-8111-111111111111';
RESET ROLE;

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);
DO $$
DECLARE
  v_resolution text;
BEGIN
  SELECT c.resolution INTO v_resolution
  FROM public.get_my_cyber_complaints() c
  LIMIT 1;
  IF v_resolution <> 'Votre demande a été traitée.' THEN
    RAISE EXCEPTION 'Client must see the resolution of their own complaint';
  END IF;
END;
$$;
RESET ROLE;

SELECT 'CYBER client complaint smoke tests passed' AS result;
