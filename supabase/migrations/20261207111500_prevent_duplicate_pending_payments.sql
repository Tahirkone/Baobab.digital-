-- Prevent two simultaneous pending payment rows for the same order.
-- Existing duplicate check was clean when this migration was prepared.
create unique index if not exists payments_one_pending_per_order
  on public.payments (order_id)
  where status = 'non_confirme' and order_id is not null;
