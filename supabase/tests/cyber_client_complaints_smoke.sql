-- Client complaint intake: ownership, validation, and admin access.
INSERT INTO public.profiles(id, role) VALUES
  ('11111111-1111-4111-8111-111111111111', 'client'),
  ('22222222-2222-4222-8222-222222222222', 'client'),
  ('33333333-3333-4333-8333-333333333333', 'admin');

INSERT INTO public.orders(id, client_id, status, total_fcfa) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-4111-8111-111111111111', 'nouvelle_demande', 1000),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '22222222-2222-4222-8222-222222222222', 'nouvelle_demande', 2000);

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);

SELECT public.submit_cyber_complaint(
  'Problème de commande',
  'Je souhaite signaler un problème sur ma commande.',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
);

DO $$
DECLARE
  v_count integer;
BEGIN
  SELECT count(*) INTO v_count FROM public.cyber_complaints;
  IF v_count <> 1 THEN RAISE EXCEPTION 'Client must see only their own complaint'; END IF;

  BEGIN
    PERFORM public.submit_cyber_complaint(
      'Commande étrangère',
      'Cette commande appartient à un autre client.',
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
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

SELECT 'CYBER client complaint smoke tests passed' AS result;
