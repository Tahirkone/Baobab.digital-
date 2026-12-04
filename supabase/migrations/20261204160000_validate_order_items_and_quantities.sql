-- Validate every requested service and quantity on the server.
-- Prices are always read from the services table, never from client input.
CREATE OR REPLACE FUNCTION public.place_order(p_items jsonb, p_desc text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_order_id uuid;
  v_percent integer;
  v_total bigint := 0;
  v_item record;
  v_unit_price bigint;
  v_requested_count integer;
  v_valid_count integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Connexion requise';
  END IF;

  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_items) < 1
     OR jsonb_array_length(p_items) > 20 THEN
    RAISE EXCEPTION 'Panier invalide : 1 à 20 prestations maximum';
  END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_items) AS e(x)
    WHERE jsonb_typeof(e.x) IS DISTINCT FROM 'object'
       OR jsonb_typeof(e.x->'id') IS DISTINCT FROM 'number'
       OR (e.x->>'id') !~ '^[1-9][0-9]*$'
       OR (e.x->>'id')::numeric > 2147483647
       OR (e.x ? 'qty' AND (
            jsonb_typeof(e.x->'qty') IS DISTINCT FROM 'number'
            OR (e.x->>'qty') !~ '^[0-9]+$'
            OR (e.x->>'qty')::numeric < 1
            OR (e.x->>'qty')::numeric > 99
       ))
  ) THEN
    RAISE EXCEPTION 'Article ou quantité invalide';
  END IF;

  SELECT count(*) INTO v_requested_count FROM jsonb_array_elements(p_items);
  IF (
    SELECT count(DISTINCT (e.x->>'id')::integer)
    FROM jsonb_array_elements(p_items) AS e(x)
  ) <> v_requested_count THEN
    RAISE EXCEPTION 'Une prestation ne peut apparaître qu’une seule fois dans le panier';
  END IF;

  SELECT count(*) INTO v_valid_count
  FROM jsonb_array_elements(p_items) AS e(x)
  JOIN public.services s ON s.id = (e.x->>'id')::integer
  WHERE s.active = true;

  IF v_valid_count <> v_requested_count THEN
    RAISE EXCEPTION 'Une ou plusieurs prestations sont indisponibles';
  END IF;

  SELECT coalesce(max(percent), 0) INTO v_percent
  FROM public.promotions
  WHERE active
    AND (starts_at IS NULL OR starts_at <= now())
    AND (ends_at IS NULL OR ends_at >= now());

  IF v_percent < 0 OR v_percent > 100 THEN
    RAISE EXCEPTION 'Promotion invalide';
  END IF;

  INSERT INTO public.orders(client_id, description, total_fcfa)
  VALUES (auth.uid(), nullif(left(trim(coalesce(p_desc, '')), 2000), ''), 0)
  RETURNING id INTO v_order_id;

  FOR v_item IN
    SELECT s.id, s.name, s.indicative_price_fcfa AS base_price,
           coalesce((e.x->>'qty')::integer, 1) AS quantity
    FROM jsonb_array_elements(p_items) AS e(x)
    JOIN public.services s ON s.id = (e.x->>'id')::integer
    WHERE s.active = true
  LOOP
    IF v_item.base_price IS NULL OR v_item.base_price < 0 THEN
      RAISE EXCEPTION 'Tarif invalide pour une prestation';
    END IF;

    v_unit_price := (v_item.base_price::bigint * (100 - v_percent)) / 100;
    v_total := v_total + (v_unit_price * v_item.quantity);
    IF v_total > 2147483647 THEN
      RAISE EXCEPTION 'Montant total trop élevé';
    END IF;

    INSERT INTO public.order_items(order_id, service_id, name_snapshot, unit_price_fcfa, quantity)
    VALUES (v_order_id, v_item.id, v_item.name, v_unit_price::integer, v_item.quantity);
  END LOOP;

  UPDATE public.orders SET total_fcfa = v_total::integer WHERE id = v_order_id;
  RETURN v_order_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.place_order(jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.place_order(jsonb, text) TO authenticated;
