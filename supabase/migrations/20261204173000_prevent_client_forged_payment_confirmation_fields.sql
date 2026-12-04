-- Client payment submissions must never be able to forge confirmation metadata.
-- The database remains the authority for amount, receipt, confirmation and provider callback fields.

create or replace function public.trg_pay_before()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if tg_op = 'INSERT' then
    select o.total_fcfa
      into new.amount_fcfa
      from public.orders o
     where o.id = new.order_id;

    if not found then
      raise exception 'Commande introuvable pour ce paiement';
    end if;

    new.status := 'non_confirme';
    new.confirmed_by := null;
    new.confirmed_at := null;
    new.receipt_no := null;
    new.provider := null;
    new.provider_ref := null;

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
      'RC-' || pg_catalog.to_char(pg_catalog.now() at time zone 'utc', 'YYMMDD') || '-' ||
      pg_catalog.upper(pg_catalog.substr(pg_catalog.md5(new.id::text), 1, 6))
    );
    new.confirmed_at := coalesce(new.confirmed_at, pg_catalog.now());
  end if;

  return new;
end;
$function$;
