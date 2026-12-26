-- Additive upgrade. Existing administrator profiles remain valid until explicitly overridden.
create table public.rental_staff (
  id uuid primary key references auth.users on delete cascade,
  role text not null check(role in ('owner','admin','delivery','finance','support','revoked'))
);
alter table public.rental_staff enable row level security;
revoke all on public.rental_staff from public,anon,authenticated;
grant select on public.rental_staff to service_role;
create function public.rental_role(person uuid) returns text language sql stable security definer set search_path=public,pg_temp as $$
  select coalesce((select role from rental_staff where id=person),(select role from profiles where id=person))
$$;
create function public.rental_assign(person uuid, target_id uuid, permission text) returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if rental_role(person) is distinct from 'owner' or target_id=person or permission='owner'
    or exists(select 1 from rental_staff where id=target_id and role='owner') then
    raise exception 'Owner access required';
  end if;
  insert into rental_staff(id,role) values(target_id,permission)
    on conflict(id) do update set role=excluded.role;
  insert into rental_history(actor,activity,target) values(person,'Staff role • '||permission,target_id);
end $$;
create unique index rental_request_key on public.rental_records ((detail->>'requestHash'))
  where kind='orders' and detail ? 'requestHash';
create index rental_linked_enquiry on public.rental_records ((detail->>'order')) where kind='requests';
create index rental_status_created on public.rental_records ((detail->>'status'),(detail->>'created') desc) where kind='orders';
-- Read projections only. Mutations always use rental_read and rental_commit under revision control.
create function public.rental_view(mode text, ref text default '') returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
select jsonb_build_object('revision',revision,'config',configuration,
 'orders',coalesce((select jsonb_agg(
   case when mode='calendar' then jsonb_build_object('units',detail->'units','start',detail->'start','end',detail->'end','blockedUntil',detail->'blockedUntil','status',detail->'status','expires',detail->'expires','coupon',detail->'coupon')
   when mode='overview' then detail - array['customer','secret','checks','agreement','pass','history','notes','route','driver','fingerprint','requestHash'] || jsonb_build_object('customer',jsonb_build_object('name',''),'payments',coalesce((select jsonb_agg(p - array['evidence','reference','method']) from jsonb_array_elements(detail->'payments') p),'[]'))
   else detail end order by detail->>'created' desc)
   from rental_records where kind='orders' and
   (mode='overview' or (mode='calendar' and (detail->>'status' not in ('Cancelled','Rejected','Expired') and (detail->>'status'<>'Completed' or detail->>'coupon'<>''))) or (mode='track' and id=ref))),'[]'),
 'requests',coalesce((select jsonb_agg(case when mode='overview' then jsonb_build_object('order',detail->'order','topic',detail->'topic','status',detail->'status','id',id) else detail end)
   from rental_records where kind='requests' and ((mode='overview' and detail->>'status' not in ('Completed','Rejected')) or (mode='track' and (id=ref or detail->>'order'=ref)))),'[]'),
 'expenses',coalesce((select jsonb_agg(detail-'description') from rental_records where mode='overview' and kind='expenses'),'[]'),
 'audit','[]'::jsonb) from rental_control where id
$$;
revoke all on function rental_role(uuid),rental_assign(uuid,uuid,text),rental_view(text,text) from public,anon,authenticated;
grant execute on function rental_role(uuid),rental_assign(uuid,uuid,text),rental_view(text,text) to service_role;

-- Enforce reference uniqueness even for overlapping writers and payment edits.
create table public.rental_payment_refs (
  reference text primary key,
  order_id text not null
);
alter table public.rental_payment_refs enable row level security;
revoke all on public.rental_payment_refs from public,anon,authenticated;
insert into public.rental_payment_refs
  select lower(trim(p->>'reference')),id from public.rental_records
  cross join lateral jsonb_array_elements(detail->'payments') p where kind='orders';
create function public.rental_index_payments() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if new.kind='orders' and (tg_op='INSERT' or old.detail->'payments' is distinct from new.detail->'payments') then
    delete from rental_payment_refs where order_id=new.id;
    insert into rental_payment_refs select lower(trim(p->>'reference')),new.id from jsonb_array_elements(new.detail->'payments') p;
  end if;
  return new;
end $$;
revoke all on function rental_index_payments() from public,anon,authenticated;
create index rental_payment_order on public.rental_payment_refs(order_id);
create trigger rental_payment_index after insert or update on public.rental_records for each row execute function public.rental_index_payments();

create function public.rental_orders_page(term text, state_filter text, since_date date, offset_rows integer)
returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
 with matching as (
    select id,detail from rental_records where kind='orders'
    and (term='' or strpos(lower(concat_ws(' ',id,detail#>>'{customer,name}',detail#>>'{customer,email}',detail#>>'{customer,phone}',detail->>'units')),lower(term))>0
      or exists(select 1 from rental_payment_refs r where r.order_id=rental_records.id and strpos(reference,lower(term))>0))
    and (state_filter='' or state_filter=case when detail->>'status' in ('Pending Approval','Under Review') and (detail->>'expires')::bigint between 1 and extract(epoch from now())*1000 then 'Expired' else detail->>'status' end)
    and (since_date is null or exists (select from unnest(array[detail->>'start',detail->>'end',detail->>'created'] || array(select p->>'at' from jsonb_array_elements(detail->'payments') p)) ms
        where (to_timestamp(ms::numeric / 1000) at time zone 'Asia/Kolkata')::date=since_date))
 )
 select jsonb_build_object('count',(select count(*) from matching),'rows',coalesce((select jsonb_agg(item) from
   (select (detail - array['secret','pass','checks','agreement','notes','requestHash','fingerprint','route']) ||
     jsonb_build_object('customer',jsonb_build_object('name',detail#>>'{customer,name}')) as item
     from matching order by detail->>'created' desc,id limit 20 offset greatest(0,offset_rows)) items),'[]'))
$$;
revoke all on function rental_orders_page(text,text,date,integer) from public,anon,authenticated;
grant execute on function rental_orders_page(text,text,date,integer) to service_role;
