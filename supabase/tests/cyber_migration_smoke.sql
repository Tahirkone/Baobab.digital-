-- Smoke tests for the CYBER pricing, Storage and two-PDG migrations.
-- Run only against the disposable PostgreSQL CI database.

INSERT INTO public.profiles(id, role) VALUES
  ('11111111-1111-4111-8111-111111111111', 'client'),
  ('22222222-2222-4222-8222-222222222222', 'client'),
  ('33333333-3333-4333-8333-333333333333', 'admin'),
  ('44444444-4444-4444-8444-444444444444', 'admin');

DO $legacy$
BEGIN
  IF (SELECT price_finalized FROM public.orders WHERE id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd') IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Legacy unreviewed client order must be marked unfinalized';
  END IF;
  IF (SELECT price_finalized FROM public.orders WHERE id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee') IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Legacy order with a pending payment must preserve its current payment flow';
  END IF;
  IF (SELECT price_finalized FROM public.orders WHERE id = 'ffffffff-ffff-4fff-8fff-ffffffffffff') IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Legacy admin-created order must preserve its final price';
  END IF;
END;
$legacy$;

INSERT INTO public.orders(id, client_id, total_fcfa) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-4111-8111-111111111111', 10000),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '11111111-1111-4111-8111-111111111111', 1500),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', '11111111-1111-4111-8111-111111111111', 0),
  ('99999999-9999-4999-8999-999999999999', '22222222-2222-4222-8222-222222222222', 5000);

INSERT INTO public.services(id, name, kind, file_path)
VALUES (77, 'Produit test', 'produit', 'product/product.pdf');

INSERT INTO public.order_items(order_id, service_id, name_snapshot)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 77, 'Produit test');

INSERT INTO public.order_files(order_id, file_name, storage_path, kind) VALUES
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'livrable.pdf', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/livrable.pdf', 'deliverable'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'source.pdf', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/source.pdf', 'client_upload'),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'gratuit.pdf', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc/gratuit.pdf', 'deliverable');

INSERT INTO public.messages(client_id, thread, order_id, attachment_path, audio_path) VALUES
  ('11111111-1111-4111-8111-111111111111', 'order', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
   'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/livrable.pdf', NULL),
  ('11111111-1111-4111-8111-111111111111', 'order', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
   NULL, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/vocal.ogg'),
  ('11111111-1111-4111-8111-111111111111', 'support', NULL,
   '11111111-1111-4111-8111-111111111111/support.pdf', NULL);

INSERT INTO storage.objects(bucket_id, name) VALUES
  ('order-files', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/livrable.pdf'),
  ('order-files', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/source.pdf'),
  ('order-files', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/vocal.ogg'),
  ('order-files', '11111111-1111-4111-8111-111111111111/support.pdf'),
  ('order-files', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc/gratuit.pdf'),
  ('products', 'product/product.pdf'),
  ('proofs', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/preuve.pdf');

-- A negative final price must be rejected by the database.
DO $negative_price$
BEGIN
  BEGIN
    UPDATE public.orders SET total_fcfa = -1
    WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    RAISE EXCEPTION 'TEST_FAILURE: negative order price was accepted';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;
END;
$negative_price$;

-- A new client order must be unfinalized, and cannot accept a payment row.
DO $price_gate$
BEGIN
  IF (SELECT price_finalized FROM public.orders WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'New client orders must start with price_finalized=false';
  END IF;

  BEGIN
    INSERT INTO public.payments(order_id, amount_fcfa, status)
    VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 10000, 'non_confirme');
    RAISE EXCEPTION 'TEST_FAILURE: payment was accepted before price finalization';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'Le prix définitif%' THEN RAISE; END IF;
  END;
END;
$price_gate$;

-- Before finalization/payment, deliverables and products stay hidden, while
-- client uploads, support attachments and order voice messages remain readable.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);

DO $$
DECLARE
  v_count integer;
BEGIN
  SELECT count(*) INTO v_count FROM storage.objects
   WHERE bucket_id = 'order-files' AND name = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/livrable.pdf';
  IF v_count <> 0 THEN RAISE EXCEPTION 'Unpaid deliverable leaked through order message path'; END IF;

  SELECT count(*) INTO v_count FROM storage.objects
   WHERE bucket_id = 'order-files' AND name = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc/gratuit.pdf';
  IF v_count <> 0 THEN RAISE EXCEPTION 'Unfinalized zero-price order leaked a deliverable'; END IF;

  SELECT count(*) INTO v_count FROM storage.objects
   WHERE bucket_id = 'order-files' AND name = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/source.pdf';
  IF v_count <> 1 THEN RAISE EXCEPTION 'Client upload should remain readable'; END IF;

  SELECT count(*) INTO v_count FROM storage.objects
   WHERE bucket_id = 'order-files' AND name = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/vocal.ogg';
  IF v_count <> 1 THEN RAISE EXCEPTION 'Order voice message should remain readable'; END IF;

  SELECT count(*) INTO v_count FROM storage.objects
   WHERE bucket_id = 'order-files' AND name = '11111111-1111-4111-8111-111111111111/support.pdf';
  IF v_count <> 1 THEN RAISE EXCEPTION 'Support attachment should remain readable'; END IF;

  SELECT count(*) INTO v_count FROM storage.objects
   WHERE bucket_id = 'products' AND name = 'product/product.pdf';
  IF v_count <> 0 THEN RAISE EXCEPTION 'Unfinalized product download leaked'; END IF;

  -- Payment proofs remain readable only for the owning client.
  SELECT count(*) INTO v_count FROM storage.objects
   WHERE bucket_id = 'proofs' AND name = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/preuve.pdf';
  IF v_count <> 1 THEN RAISE EXCEPTION 'Client payment proof should remain readable'; END IF;

  SELECT count(*) INTO v_count FROM storage.objects
   WHERE bucket_id = 'proofs' AND name = '99999999-9999-4999-8999-999999999999/other-proof.pdf';
  IF v_count <> 0 THEN RAISE EXCEPTION 'Another client payment proof leaked'; END IF;

  -- Own order folder and own support folder are uploadable.
  INSERT INTO storage.objects(bucket_id, name)
  VALUES ('order-files', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/client-new.pdf');
  INSERT INTO storage.objects(bucket_id, name)
  VALUES ('order-files', '11111111-1111-4111-8111-111111111111/new-support.pdf');
  -- Payment proof uploads must continue to work under the client's own order.
  INSERT INTO storage.objects(bucket_id, name)
  VALUES ('proofs', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/nouvelle-preuve.pdf');

  -- Another client's folder must not be writable.
  BEGIN
    INSERT INTO storage.objects(bucket_id, name)
    VALUES ('order-files', '22222222-2222-4222-8222-222222222222/not-yours.pdf');
    RAISE EXCEPTION 'TEST_FAILURE: cross-client upload was accepted';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    INSERT INTO storage.objects(bucket_id, name)
    VALUES ('proofs', '99999999-9999-4999-8999-999999999999/not-yours.pdf');
    RAISE EXCEPTION 'TEST_FAILURE: cross-client payment proof upload was accepted';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END;
$$;

RESET ROLE;

-- Finalizing a price allows a zero-FCFA order, but paid orders still require
-- a confirmed payment before deliverables/products are readable.
UPDATE public.orders SET price_finalized = true WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

DO $block$
BEGIN
  BEGIN
    INSERT INTO public.payments(order_id, amount_fcfa, status)
    VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 9999, 'non_confirme');
    RAISE EXCEPTION 'TEST_FAILURE: payment with a different amount was accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'Le montant du paiement doit être exactement%' THEN RAISE; END IF;
  END;
END;
$block$;

INSERT INTO public.payments(order_id, amount_fcfa, status)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 10000, 'non_confirme');

DO $$
BEGIN
  BEGIN
    UPDATE public.orders SET total_fcfa = 11000 WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    RAISE EXCEPTION 'TEST_FAILURE: amount changed after a pending payment';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'Le montant ne peut plus être modifié%' THEN RAISE; END IF;
  END;
END;
$$;

UPDATE public.payments SET status = 'confirme', confirmed_at = now()
WHERE order_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
UPDATE public.orders SET price_finalized = true WHERE id IN (
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
);
INSERT INTO public.payments(order_id, amount_fcfa, status)
VALUES ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 1500, 'confirme');

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);

DO $$
DECLARE
  v_count integer;
BEGIN
  SELECT count(*) INTO v_count FROM storage.objects
   WHERE bucket_id = 'order-files' AND name = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/livrable.pdf';
  IF v_count <> 1 THEN RAISE EXCEPTION 'Confirmed payment should unlock deliverable'; END IF;

  SELECT count(*) INTO v_count FROM storage.objects
   WHERE bucket_id = 'products' AND name = 'product/product.pdf';
  IF v_count <> 1 THEN RAISE EXCEPTION 'Confirmed payment should unlock product'; END IF;

  SELECT count(*) INTO v_count FROM storage.objects
   WHERE bucket_id = 'order-files' AND name = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc/gratuit.pdf';
  IF v_count <> 1 THEN RAISE EXCEPTION 'Finalized zero-price order should unlock free deliverable'; END IF;
END;
$$;

RESET ROLE;

-- Even administrators cannot write directly to the wallet ledger or insert a
-- large expense without the approval workflow. Small expenses remain immediate.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', false);
DO $block$
BEGIN
  BEGIN
    INSERT INTO public.wallet_entries(kind, amount_fcfa, note)
    VALUES ('retrait', 1, 'Écriture directe interdite');
    RAISE EXCEPTION 'TEST_FAILURE: direct wallet ledger write was accepted';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    INSERT INTO public.expenses(description, amount_fcfa, expense_date)
    VALUES ('Grande dépense directe', 25000, current_date);
    RAISE EXCEPTION 'TEST_FAILURE: large direct expense was accepted';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  INSERT INTO public.expenses(description, amount_fcfa, expense_date)
  VALUES ('Petite dépense autorisée', 1000, current_date);
END;
$block$;
RESET ROLE;

-- Two distinct administrators are required for wallet withdrawals and large expenses.
INSERT INTO public.wallet_entries(kind, amount_fcfa, note)
VALUES ('credit', 100000, 'Solde de test');

DO $$
DECLARE
  v_wallet_request uuid;
  v_expense_request uuid;
  v_result text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', true);
  v_wallet_request := public.request_wallet_withdrawal(30000, 'Retrait de test');
  v_result := public.approve_wallet_withdrawal(v_wallet_request);
  IF v_result <> 'first_approval_recorded' THEN RAISE EXCEPTION 'First wallet approval was not recorded'; END IF;

  BEGIN
    PERFORM public.approve_wallet_withdrawal(v_wallet_request);
    RAISE EXCEPTION 'TEST_FAILURE: same PDG approved wallet withdrawal twice';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'La deuxième validation%' THEN RAISE; END IF;
  END;

  PERFORM set_config('request.jwt.claim.sub', '44444444-4444-4444-8444-444444444444', true);
  v_result := public.approve_wallet_withdrawal(v_wallet_request);
  IF v_result <> 'withdrawal_approved' THEN RAISE EXCEPTION 'Second wallet approval failed'; END IF;

  PERFORM set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', true);
  v_expense_request := public.request_expense_approval('Dépense de test', 25000, current_date);
  v_result := public.approve_expense_request(v_expense_request);
  IF v_result <> 'first_approval_recorded' THEN RAISE EXCEPTION 'First expense approval was not recorded'; END IF;

  PERFORM set_config('request.jwt.claim.sub', '44444444-4444-4444-8444-444444444444', true);
  v_result := public.approve_expense_request(v_expense_request);
  IF v_result <> 'expense_approved' THEN RAISE EXCEPTION 'Second expense approval failed'; END IF;

  IF NOT EXISTS (SELECT 1 FROM public.wallet_entries WHERE kind = 'retrait' AND amount_fcfa = 30000) THEN
    RAISE EXCEPTION 'Approved wallet withdrawal was not written to the ledger';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.expenses WHERE amount_fcfa = 25000 AND description = 'Dépense de test') THEN
    RAISE EXCEPTION 'Approved large expense was not written to the ledger';
  END IF;
END;
$$;

SELECT 'CYBER migration smoke tests passed' AS result;
