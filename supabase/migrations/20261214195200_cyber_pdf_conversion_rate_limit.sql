-- Durable per-IP quota for public CYBER PDF-to-Word conversions.
-- Only a keyed HMAC of the client IP is stored; raw IP addresses are never persisted.
create table if not exists public.cyber_pdf_conversion_limits (
  ip_hash text primary key check (length(ip_hash) = 64),
  window_started_at timestamptz not null default now(),
  request_count integer not null default 0 check (request_count >= 0),
  updated_at timestamptz not null default now()
);

create index if not exists cyber_pdf_conversion_limits_updated_at_idx
  on public.cyber_pdf_conversion_limits (updated_at);

alter table public.cyber_pdf_conversion_limits enable row level security;
revoke all on table public.cyber_pdf_conversion_limits from public, anon, authenticated;
grant all on table public.cyber_pdf_conversion_limits to service_role;

create or replace function public.consume_cyber_pdf_conversion_quota(p_ip_hash text)
returns table(allowed boolean, retry_after_seconds integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
  v_window_started_at timestamptz;
begin
  if p_ip_hash is null or length(p_ip_hash) <> 64 or p_ip_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid quota key';
  end if;

  delete from public.cyber_pdf_conversion_limits
  where updated_at < now() - interval '7 days';

  insert into public.cyber_pdf_conversion_limits as limits
    (ip_hash, window_started_at, request_count, updated_at)
  values (p_ip_hash, now(), 1, now())
  on conflict (ip_hash) do update
  set
    window_started_at = case
      when limits.window_started_at <= now() - interval '1 hour' then now()
      else limits.window_started_at
    end,
    request_count = case
      when limits.window_started_at <= now() - interval '1 hour' then 1
      else limits.request_count + 1
    end,
    updated_at = now()
  returning limits.request_count, limits.window_started_at
  into v_count, v_window_started_at;

  return query
  select
    v_count <= 5,
    greatest(1, ceil(extract(epoch from (v_window_started_at + interval '1 hour' - now())))::integer);
end;
$$;

revoke all on function public.consume_cyber_pdf_conversion_quota(text) from public, anon, authenticated;
grant execute on function public.consume_cyber_pdf_conversion_quota(text) to service_role;
