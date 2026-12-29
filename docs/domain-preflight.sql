-- Read-only. Run in the intended Supabase project's SQL Editor.
select
  to_regclass('public.rental_control') is not null as v2_control,
  to_regclass('public.rental_records') is not null as v2_records,
  to_regprocedure('public.rental_read()') is not null as v2_read,
  to_regclass('public.rental_staff') is not null as v21_staff,
  to_regclass('public.rental_payment_refs') is not null as v21_receipts,
  to_regprocedure('public.rental_view(text,text)') is not null as v21_view,
  to_regprocedure('public.rental_orders_page(text,text,date,integer)') is not null as v21_orders;
