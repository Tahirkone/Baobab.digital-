-- CYBER CLIENT: permettre aux clients de déposer et suivre leurs propres réclamations.
-- Les décisions et mises à jour restent réservées aux administrateurs GESTION.
GRANT SELECT, INSERT, UPDATE ON TABLE public.cyber_complaints TO authenticated;

DROP POLICY IF EXISTS cyber_complaints_client_select_own ON public.cyber_complaints;
CREATE POLICY cyber_complaints_client_select_own
  ON public.cyber_complaints
  FOR SELECT
  TO authenticated
  USING (client_id = (SELECT auth.uid()));

CREATE OR REPLACE FUNCTION public.submit_cyber_complaint(
  p_subject text,
  p_details text,
  p_order_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_complaint_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Connexion requise pour déposer une réclamation.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = v_uid AND p.role = 'client'
  ) THEN
    RAISE EXCEPTION 'Seuls les comptes clients peuvent déposer une réclamation.';
  END IF;

  IF length(btrim(coalesce(p_subject, ''))) < 3
     OR length(btrim(coalesce(p_subject, ''))) > 180 THEN
    RAISE EXCEPTION 'L’objet doit contenir entre 3 et 180 caractères.';
  END IF;

  IF length(btrim(coalesce(p_details, ''))) < 10
     OR length(btrim(coalesce(p_details, ''))) > 5000 THEN
    RAISE EXCEPTION 'La description doit contenir entre 10 et 5 000 caractères.';
  END IF;

  IF p_order_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.id = p_order_id AND o.client_id = v_uid
  ) THEN
    RAISE EXCEPTION 'La commande sélectionnée ne vous appartient pas.';
  END IF;

  INSERT INTO public.cyber_complaints (
    client_id, order_id, subject, details, priority, status, created_by
  )
  VALUES (
    v_uid, p_order_id, btrim(p_subject), btrim(p_details), 'normal', 'open', v_uid
  )
  RETURNING id INTO v_complaint_id;

  RETURN v_complaint_id;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_cyber_complaint(text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_cyber_complaint(text, text, uuid) TO authenticated;
