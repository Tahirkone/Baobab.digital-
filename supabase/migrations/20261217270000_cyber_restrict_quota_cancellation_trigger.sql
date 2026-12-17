-- This function is invoked only by the orders table trigger.
-- Prevent direct calls through the Supabase Data API.
revoke all on function public.restore_cyber_quota_on_order_cancellation()
  from public, anon, authenticated;
