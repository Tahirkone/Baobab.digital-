-- CYBER: remove a permissive Storage SELECT policy that bypasses
-- the payment gate already enforced by s_priv_r.
--
-- PostgreSQL permissive policies are combined with OR. Keeping
-- cyber_order_files_read would therefore let a client read deliverables
-- in their own order before payment, even when s_priv_r denies access.
-- The remaining s_priv_r policy allows admins and clients to read their
-- own order files, while withholding deliverables until a confirmed payment
-- exists (or the order total is zero).

DROP POLICY IF EXISTS cyber_order_files_read ON storage.objects;

-- Fix the private products bucket read policy. The previous condition
-- compared services.file_path with services.name, so legitimate purchased
-- product files could never match the Storage object path.
DROP POLICY IF EXISTS s_prod_r ON storage.objects;

CREATE POLICY s_prod_r
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'products'
  AND (
    (SELECT public.is_admin())
    OR EXISTS (
      SELECT 1
      FROM public.services s
      JOIN public.order_items i ON i.service_id = s.id
      JOIN public.orders o ON o.id = i.order_id
      WHERE s.file_path = storage.objects.name
        AND o.client_id = (SELECT auth.uid())
        AND (
          o.total_fcfa = 0
          OR EXISTS (
            SELECT 1
            FROM public.payments p
            WHERE p.order_id = o.id
              AND p.status = 'confirme'
          )
        )
    )
  )
);
