-- CYBER: prevent clients from paying indicative prices before PDG finalization.
-- Existing orders keep their current behavior; new client orders start unpriced.
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS price_finalized boolean NOT NULL DEFAULT true;

-- A final amount must never be negative (including admin edits).
DO $block$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'orders_total_fcfa_nonnegative'
      AND conrelid = 'public.orders'::regclass
  ) THEN
    ALTER TABLE public.orders
      ADD CONSTRAINT orders_total_fcfa_nonnegative CHECK (total_fcfa >= 0) NOT VALID;
  END IF;
END;
$block$;
ALTER TABLE public.orders VALIDATE CONSTRAINT orders_total_fcfa_nonnegative;

-- Legacy client requests still waiting for first review must not be treated
-- as final-priced. Keep existing pending/confirmed payment flows untouched.
UPDATE public.orders o
   SET price_finalized = false
 WHERE coalesce(o.created_by, 'client') = 'client'
   AND o.status = 'nouvelle_demande'
   AND NOT EXISTS (
     SELECT 1
     FROM public.payments p
     WHERE p.order_id = o.id
       AND p.status IN ('non_confirme', 'confirme')
   );

CREATE OR REPLACE FUNCTION public.cyber_mark_client_order_price_unfinalized()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF coalesce(NEW.created_by, 'client') = 'client' THEN
    NEW.price_finalized := false;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS cyber_mark_client_order_price_unfinalized ON public.orders;
CREATE TRIGGER cyber_mark_client_order_price_unfinalized
BEFORE INSERT ON public.orders
FOR EACH ROW
EXECUTE FUNCTION public.cyber_mark_client_order_price_unfinalized();

COMMENT ON COLUMN public.orders.price_finalized IS
  'True only when CYBER has confirmed the exact amount. New client orders are unfinalized until an admin sets the final price.';

-- Defense in depth: no payment row can be created or confirmed against an
-- unfinalized client order, even if a future UI path bypasses the checkout page.
CREATE OR REPLACE FUNCTION public.cyber_require_finalized_order_price_for_payment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_price_finalized boolean;
  v_order_total integer;
BEGIN
  -- Serialize payment creation with any simultaneous admin price change.
  SELECT o.price_finalized, o.total_fcfa
    INTO v_price_finalized, v_order_total
    FROM public.orders o
   WHERE o.id = NEW.order_id
   FOR UPDATE;

  IF NOT FOUND OR v_price_finalized IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Le prix définitif de la commande doit être confirmé avant tout paiement';
  END IF;

  IF NEW.amount_fcfa IS DISTINCT FROM v_order_total THEN
    RAISE EXCEPTION 'Le montant du paiement doit être exactement égal au prix définitif de la commande';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS cyber_require_finalized_order_price_for_payment ON public.payments;
CREATE TRIGGER cyber_require_finalized_order_price_for_payment
BEFORE INSERT OR UPDATE ON public.payments
FOR EACH ROW
EXECUTE FUNCTION public.cyber_require_finalized_order_price_for_payment();

-- Keep the amount immutable once a payment attempt is pending or paid.
-- A refused attempt does not lock the amount; an admin may correct and retry.
CREATE OR REPLACE FUNCTION public.cyber_prevent_price_change_after_payment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.total_fcfa IS DISTINCT FROM OLD.total_fcfa
     AND EXISTS (
       SELECT 1
       FROM public.payments p
       WHERE p.order_id = OLD.id
         AND p.status IN ('non_confirme', 'confirme')
     ) THEN
    RAISE EXCEPTION 'Le montant ne peut plus être modifié lorsqu’un paiement est en attente ou confirmé';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS cyber_prevent_price_change_after_payment ON public.orders;
CREATE TRIGGER cyber_prevent_price_change_after_payment
BEFORE UPDATE ON public.orders
FOR EACH ROW
EXECUTE FUNCTION public.cyber_prevent_price_change_after_payment();
