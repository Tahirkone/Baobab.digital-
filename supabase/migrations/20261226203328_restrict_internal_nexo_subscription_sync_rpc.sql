-- Internal catalog synchronization is a trigger-only SECURITY DEFINER routine.
-- It must never be exposed as a callable PostgREST RPC.
REVOKE ALL ON FUNCTION public.sync_nexo_subscription_service() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sync_nexo_subscription_service() FROM anon;
REVOKE ALL ON FUNCTION public.sync_nexo_subscription_service() FROM authenticated;
