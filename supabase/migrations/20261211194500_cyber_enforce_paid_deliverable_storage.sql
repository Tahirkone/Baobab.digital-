-- CYBER: close Storage SELECT paths that could bypass the payment gate.
-- PostgreSQL permissive policies are OR-combined, so every client-readable
-- policy for order-files must enforce the same ownership/payment conditions.

DROP POLICY IF EXISTS cyber_order_files_read ON storage.objects;
DROP POLICY IF EXISTS s_priv_r ON storage.objects;
-- Remove the broad legacy policies and replace order-file access with scoped rules.
DROP POLICY IF EXISTS s_priv_w ON storage.objects;
DROP POLICY IF EXISTS cyber_order_files_upload ON storage.objects;

CREATE POLICY cyber_order_files_upload
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'order-files'
  AND (
    (SELECT public.is_admin())
    -- Support attachments are stored under the authenticated client's own folder.
    OR (storage.foldername(name))[1] = (SELECT auth.uid())::text
    -- Order attachments are stored under the order UUID and require ownership.
    OR EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id::text = (storage.foldername(storage.objects.name))[1]
        AND o.client_id = (SELECT auth.uid())
    )
  )
);

-- Payment proofs are stored in the private "proofs" bucket under the order UUID.
-- Replace the existing policy so this migration can be safely rehearsed against
-- databases where the earlier client-only policy is already present.
DROP POLICY IF EXISTS cyber_payment_proofs_upload ON storage.objects;
CREATE POLICY cyber_payment_proofs_upload
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'proofs'
  AND (
    (SELECT public.is_admin())
    OR EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id::text = (storage.foldername(storage.objects.name))[1]
        AND o.client_id = (SELECT auth.uid())
    )
  )
);

-- Client access to order files is based on the authoritative order_files
-- metadata row, not merely a user-controlled folder prefix. This prevents
-- a deliverable stored under a client's own folder from bypassing payment.
CREATE POLICY s_priv_r
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'order-files'
  AND (
    (SELECT public.is_admin())
    OR EXISTS (
      SELECT 1
      FROM public.order_files f
      JOIN public.orders o ON o.id = f.order_id
      WHERE f.storage_path = storage.objects.name
        AND o.client_id = (SELECT auth.uid())
        AND (
          f.kind <> 'deliverable'
          OR (
            o.price_finalized = true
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
    )
    OR EXISTS (
      SELECT 1
      FROM public.messages m
      WHERE (m.attachment_path = storage.objects.name OR m.audio_path = storage.objects.name)
        AND m.client_id = (SELECT auth.uid())
        AND m.thread = 'support'
        AND m.order_id IS NULL
    )
    -- Order-thread voice messages are stored outside order_files metadata.
    -- Allow those conversation files, but never allow a deliverable through
    -- this message-based path.
    OR EXISTS (
      SELECT 1
      FROM public.messages m
      JOIN public.orders o ON o.id = m.order_id
      WHERE (m.attachment_path = storage.objects.name OR m.audio_path = storage.objects.name)
        AND m.client_id = (SELECT auth.uid())
        AND o.client_id = (SELECT auth.uid())
        AND m.thread = 'order'
        AND NOT EXISTS (
          SELECT 1
          FROM public.order_files f
          WHERE f.storage_path = storage.objects.name
            AND f.kind = 'deliverable'
        )
    )
  )
);

-- Payment proofs keep their dedicated cyber_payment_proofs_read policy.
-- Fix the private products bucket read policy: the old condition compared
-- services.file_path with services.name instead of the Storage object path.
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
        AND o.price_finalized = true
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
