-- Read-only after V2.1. Every column should be true. No customer rows returned.
with protected_tables as (
  select c.oid, c.relrowsecurity
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relname in (
    'rental_control','rental_records','rental_allocations','rental_history',
    'rental_versions','rental_staff','rental_payment_refs')
), protected_functions as (
  select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname in (
    'rental_role','rental_assign','rental_read','rental_view',
    'rental_orders_page','rental_commit','rental_catalog','rental_log')
)
select (select count(*)=7 and bool_and(relrowsecurity) from protected_tables) as rls_enabled,
  not exists (select from protected_tables where
    has_table_privilege('anon',oid,'SELECT,INSERT,UPDATE,DELETE') or
    has_table_privilege('authenticated',oid,'SELECT,INSERT,UPDATE,DELETE')) as tables_private,
  (select count(*)=8 and bool_and(
    has_function_privilege('service_role',oid,'EXECUTE') and
    not has_function_privilege('anon',oid,'EXECUTE') and
    not has_function_privilege('authenticated',oid,'EXECUTE')
  ) from protected_functions) as server_only_functions,
  exists (select from pg_trigger where tgrelid='public.rental_records'::regclass
    and tgname='rental_payment_index' and tgenabled in ('O','A')) as receipt_trigger,
  exists (select from pg_constraint where conrelid='public.rental_allocations'::regclass
    and contype='x' and convalidated) as overlap_protection;
