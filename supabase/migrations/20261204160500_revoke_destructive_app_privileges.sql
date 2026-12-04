-- Remove direct destructive privileges from application roles.
-- Row-level security remains responsible for authorized row-level operations.
REVOKE TRUNCATE ON TABLE
  public.profiles, public.orders, public.order_items, public.payments,
  public.messages, public.order_files, public.app_settings
FROM anon, authenticated;

REVOKE DELETE ON TABLE
  public.profiles, public.orders, public.order_items, public.payments,
  public.messages, public.order_files
FROM anon, authenticated;
