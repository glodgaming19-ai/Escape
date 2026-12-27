-- Read only. Run after owner-gateway-check.sql and before the first claim.
with checks as (
  select
    c.relrowsecurity and not exists (
      select from pg_policy where polrelid=c.oid
    ) as rls_locked,
    not exists (
      select from (values ('anon'::name), ('authenticated'::name)) as clients(r)
      where has_table_privilege(r,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
         or has_any_column_privilege(r,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
    ) as clients_denied,
    has_table_privilege('service_role',c.oid,'SELECT')
      and not has_table_privilege('service_role',c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      and not exists (
        select from pg_attribute a where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped
        and (has_column_privilege('service_role',c.oid,a.attnum,'INSERT') <> (a.attname='requested_by')
          or has_column_privilege('service_role',c.oid,a.attnum,'UPDATE') <>
            (a.attname in ('provider_id','deadline','transaction_id','utr','verified_at')))
      ) as grants_ok,
    (select count(*) from pg_attribute where attrelid=c.oid and attnum>0 and not attisdropped)=9
      and (select count(*) from pg_constraint where conrelid=c.oid and contype='c' and convalidated)=9
      and exists (select from pg_constraint where conrelid=c.oid and contype='p'
        and pg_get_constraintdef(oid)='PRIMARY KEY (singleton)')
      and exists (select from pg_constraint where conrelid=c.oid and contype='u'
        and pg_get_constraintdef(oid)='UNIQUE (provider_id)') as constraints_ok,
    (select count(*) from public.owner_gateway_check) as attempts
  from pg_class c where c.oid='public.owner_gateway_check'::regclass
)
select case when rls_locked and clients_denied and grants_ok and constraints_ok and attempts=0
  then 'PASS' else 'STOP' end as result, checks.* from checks;
