-- Additive. The attempt lives on its rental so rental_commit atomically updates
-- the reservation, gateway state, receipt references, invoice and audit entry.
create unique index rental_gateway_order on public.rental_records
  ((detail #>> '{gateway,id}')) where kind='orders' and detail ? 'gateway';
create unique index rental_gateway_transaction on public.rental_records
  (lower(detail #>> '{gateway,transaction}')) where kind='orders' and detail ? 'gateway';
create unique index rental_gateway_utr on public.rental_records
  ((detail #>> '{gateway,utr}')) where kind='orders' and detail ? 'gateway';

create function public.rental_gateway_ready() returns boolean language sql stable
security invoker set search_path=pg_catalog as $$
  select count(*)=3 from pg_index where indisvalid and indisunique and
    indrelid='public.rental_records'::regclass and indexrelid in
    (to_regclass('public.rental_gateway_order'), to_regclass('public.rental_gateway_transaction'),
    to_regclass('public.rental_gateway_utr'));
$$;
revoke all on function public.rental_gateway_ready() from public,anon,authenticated;
grant execute on function public.rental_gateway_ready() to service_role;
