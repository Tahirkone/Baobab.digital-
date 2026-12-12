-- Keep the admin helper callable by signed-in sessions only.
-- RLS policies and SECURITY DEFINER routines continue to use it as before.
revoke all on function public.is_admin() from public;
revoke all on function public.is_admin() from anon;
grant execute on function public.is_admin() to authenticated;
