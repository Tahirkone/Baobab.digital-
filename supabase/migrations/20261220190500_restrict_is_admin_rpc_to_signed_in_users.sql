-- Anonymous visitors must not call the SECURITY DEFINER admin-check RPC.
-- Authenticated execution remains available for RLS policies and signed-in app flows.
revoke execute on function public.is_admin() from anon;
grant execute on function public.is_admin() to authenticated;
