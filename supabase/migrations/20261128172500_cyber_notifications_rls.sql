-- CYBER security hardening: notifications are private to their owner.
-- A user may update their own notification, but cannot reassign it to another account.

alter policy p_notif_r on public.notifications
  to authenticated
  using (user_id = (select auth.uid()));

alter policy p_notif_u on public.notifications
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
