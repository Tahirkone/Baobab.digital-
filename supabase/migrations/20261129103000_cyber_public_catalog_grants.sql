-- CYBER: grant only the table/function privileges required by the public catalog
-- Row-level security policies continue to determine which rows are visible or writable.
grant select on table public.services, public.news, public.app_settings to anon, authenticated;
grant insert, update, delete on table public.services to authenticated;
grant execute on function public.is_admin() to anon, authenticated;
