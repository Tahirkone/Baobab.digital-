-- NEXO: préfixe de marque + deux caractères pour les références de suivi.
-- Exemple : N01, N02, N03. Trois caractères au total.

create or replace function public.generate_short_order_number()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $function$
declare
  v_value bigint := nextval('public.orders_number_seq'::regclass) - 1;
  v_prefix_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  v_suffix_alphabet constant text := '0123456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  v_prefix_index integer;
  v_suffix_value integer;
  v_second_index integer;
  v_third_index integer;
begin
  if v_value < 0 or v_value >= 27744 then
    raise exception 'La capacité des références courtes est atteinte.';
  end if;
  v_prefix_index := (v_value / 1156)::integer + 1;
  v_suffix_value := (v_value % 1156)::integer;
  v_second_index := (v_suffix_value / 34) + 1;
  v_third_index := (v_suffix_value % 34) + 1;
  return substr(v_prefix_alphabet, v_prefix_index, 1)
    || substr(v_suffix_alphabet, v_second_index, 1)
    || substr(v_suffix_alphabet, v_third_index, 1);
end;
$function$;

-- Repartir sur une série N01, N02... pour les références déjà créées.
select setval('public.orders_number_seq'::regclass, 13873, true);

do $block$
declare
  v_order record;
begin
  for v_order in
    select id from public.orders order by created_at asc, id asc
  loop
    update public.orders
    set number = public.generate_short_order_number()
    where id = v_order.id;
  end loop;
end;
$block$;
