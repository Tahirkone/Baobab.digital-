-- The admin check is used by authenticated Gestion users and RLS policies.
-- Anonymous callers must not be able to invoke this SECURITY DEFINER RPC.
revoke execute on function public.is_admin() from anon;
grant execute on function public.is_admin() to authenticated;
