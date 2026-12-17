-- These routines are internal implementation details called by database triggers.
-- They must not be callable directly through the Supabase Data API.
revoke all on function public.apply_cyber_subscription_covered_order_total()
  from public, anon, authenticated;

-- Order quota consumption is performed by the SECURITY DEFINER order-item trigger.
-- Prevent clients from consuming their own quota through a direct RPC call.
revoke all on function public.consume_cyber_service_quota(text, bigint, text)
  from public, anon, authenticated;
