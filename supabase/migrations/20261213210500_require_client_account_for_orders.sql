-- CYBER CLIENT: guest ordering is no longer supported.
-- Visitors may browse the public catalogue, but an authenticated account is required
-- for order submission, private tracking and order-file uploads.
revoke all on function public.submit_cyber_guest_order(text,text,jsonb,text,text,text,text,text,uuid) from public, anon, authenticated;
revoke all on function public.can_upload_cyber_guest_order_file(text,text) from public, anon, authenticated;
revoke all on function public.register_cyber_guest_order_file(uuid,text,text,text,text,integer) from public, anon, authenticated;
revoke all on function public.get_cyber_guest_order_status(text,text) from public, anon, authenticated;

-- Remove the anonymous upload route for guest requests. Existing files remain private
-- and can still be opened by authorized administrators through signed URLs.
drop policy if exists cyber_guest_order_upload_insert on storage.objects;
