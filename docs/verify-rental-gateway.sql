-- Read-only after both V2.1 migrations. Every column should be true.
select public.rental_gateway_ready() as unique_indexes,
  has_function_privilege('service_role','public.rental_gateway_ready()','execute') as server_ready,
  not has_function_privilege('anon','public.rental_gateway_ready()','execute') as anonymous_denied,
  not has_function_privilege('authenticated','public.rental_gateway_ready()','execute') as customer_denied,
  (select relrowsecurity from pg_class where oid='public.rental_records'::regclass) as records_rls,
  not has_table_privilege('anon','public.rental_records','select') as anonymous_records_denied,
  not has_table_privilege('authenticated','public.rental_records','select') as customer_records_denied;
