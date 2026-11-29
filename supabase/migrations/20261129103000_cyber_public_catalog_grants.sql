-- CYBER: grant the minimum table privileges required by the public catalog and app workflows.
-- RLS policies remain the authority for row-level visibility and writes.
grant select on table
  public.services, public.news, public.app_settings, public.ads, public.news_likes
to anon, authenticated;

grant select, insert, update, delete on table
  public.ads, public.expenses, public.messages, public.news_likes,
  public.order_files, public.order_items, public.orders, public.payments,
  public.profiles, public.push_tokens, public.services
to authenticated;

grant select, update on table public.app_settings to authenticated;
grant select, update on table public.notifications to authenticated;

grant execute on function public.is_admin() to anon, authenticated;
