-- Trigger functions are executed by PostgreSQL triggers, not by clients via RPC.
-- Remove the default PUBLIC EXECUTE grant while preserving trigger execution.
REVOKE EXECUTE ON FUNCTION public.cyber_prevent_price_change_after_payment() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.cyber_require_finalized_order_price_for_payment() FROM PUBLIC, anon, authenticated;
