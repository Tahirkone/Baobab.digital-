-- CYBER: prevent clients from paying indicative prices before PDG finalization.
-- Existing orders keep their current behavior; new client orders start unpriced.
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS price_finalized boolean NOT NULL DEFAULT true;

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
BEGIN
  SELECT o.price_finalized
    INTO v_price_finalized
    FROM public.orders o
   WHERE o.id = NEW.order_id;

  IF NOT FOUND OR v_price_finalized IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Le prix définitif de la commande doit être confirmé avant tout paiement';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS cyber_require_finalized_order_price_for_payment ON public.payments;
CREATE TRIGGER cyber_require_finalized_order_price_for_payment
BEFORE INSERT OR UPDATE ON public.payments
FOR EACH ROW
EXECUTE FUNCTION public.cyber_require_finalized_order_price_for_payment();
