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
