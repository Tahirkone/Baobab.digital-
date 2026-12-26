-- NEXO: références de commande courtes, uniques et faciles à communiquer.
-- 3 caractères alphanumériques (alphabet sans I/O pour éviter les confusions).

create sequence if not exists public.orders_number_seq
  as bigint minvalue 1 start with 1 increment by 1 no cycle;

create or replace function public.generate_short_order_number()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $function$
declare
  v_value bigint := nextval('public.orders_number_seq'::regclass) - 1;
  v_alphabet constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  v_code text := '';
  v_index integer;
begin
  if v_value < 0 or v_value >= 32768 then
    raise exception 'La capacité des références courtes est atteinte.';
  end if;
  for i in 1..3 loop
    v_index := (v_value % 32)::integer + 1;
    v_code := substr(v_alphabet, v_index, 1) || v_code;
    v_value := v_value / 32;
  end loop;
  return v_code;
end;
$function$;
revoke all on function public.generate_short_order_number() from public, anon, authenticated;

create or replace function public.assign_short_order_number()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  new.number := public.generate_short_order_number();
  return new;
end;
$function$;
revoke all on function public.assign_short_order_number() from public, anon, authenticated;

-- Le trigger est la seule voie d'attribution : aucune fonction RPC publique à appeler.
drop trigger if exists orders_assign_short_number on public.orders;
create trigger orders_assign_short_number
before insert on public.orders
for each row execute function public.assign_short_order_number();

-- Remplacer les références historiques sans toucher aux UUID ni aux paiements liés.
update public.orders
set number = public.generate_short_order_number();

-- Le numéro est toujours unique ; l'index orders_number_key existant protège les insertions.
alter table public.orders alter column number drop default;
select setval('public.orders_number_seq'::regclass,
  greatest((select count(*) from public.orders), 1), true);
