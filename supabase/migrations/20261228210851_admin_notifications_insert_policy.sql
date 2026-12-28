-- Allow authenticated administrators to publish notifications for client accounts.
-- Clients retain their existing own-row read/update policies.
create policy p_notif_admin_insert
on public.notifications
for insert
to authenticated
with check ((select is_admin()));
