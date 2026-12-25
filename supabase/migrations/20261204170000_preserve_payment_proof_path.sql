create or replace function public.trg_pay_before()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
begin
  if tg_op = 'INSERT' then
    select total_fcfa
      into new.amount_fcfa
      from public.orders
     where id = new.order_id;

    if not found then
      raise exception 'Commande introuvable pour ce paiement';
    end if;

    if new.proof_path is not null
       and new.proof_path not like new.order_id::text || '/%' then
      raise exception 'Le justificatif doit appartenir au dossier de cette commande';
    end if;
  end if;

  if tg_op = 'UPDATE'
     and new.status = 'confirme'
     and old.status is distinct from 'confirme' then
    new.receipt_no := coalesce(
      new.receipt_no,
      'RC-' || to_char(now() at time zone 'utc', 'YYMMDD') || '-' ||
      upper(substr(md5(new.id::text), 1, 6))
    );
    new.confirmed_at := coalesce(new.confirmed_at, now());
  end if;

  return new;
end;
$function$;
