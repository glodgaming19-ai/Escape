create table coupons(
 id text primary key check(id ~ '^[A-Z0-9-]{3,24}$'),
 kind text not null check(kind in ('fixed','percent')),
 value int not null check(value>0),
 active boolean not null default true,
 expires_at timestamptz,
 max_uses int check(max_uses is null or max_uses>0),
 plan_id text references gaming_packages,
 minimum int not null default 0 check(minimum>=0),
 check(kind='fixed' or value<=100)
);
alter table coupons enable row level security;
revoke all on coupons from anon,authenticated;
grant select,insert,update,delete on coupons to service_role;
alter table bookings add column coupon_id text references coupons;
create index bookings_coupon on bookings(coupon_id) where coupon_id is not null;

create function arena_coupon_quote(p_plan text,p_code text) returns jsonb language plpgsql set search_path=public as $$
declare v coupons; p gaming_packages; due int; discount int;
begin
 select * into p from gaming_packages where id=p_plan and active;
 select * into v from coupons where id=upper(trim(p_code)) for share;
 if p.id is null or v.id is null or not v.active or v.expires_at<=now()
   or (v.plan_id is not null and v.plan_id<>p.id)
   or (v.max_uses is not null and (select count(*) from bookings
      where coupon_id=v.id and status not in ('expired','cancelled','rejected','no-show')
      and (checkout_expires_at is null or checkout_expires_at>now() or payment='received' or upi_state='submitted'))>=v.max_uses)
   then raise exception 'Coupon unavailable' using errcode='22023'; end if;
 due:=arena_package_price(p);
 if due<v.minimum then raise exception 'Coupon minimum not met' using errcode='22023'; end if;
 discount:=least(due,case when v.kind='fixed' then v.value else round(due::numeric*v.value/100)::int end);
 return jsonb_build_object('code',v.id,'discount',discount,'total',due-discount);
end $$;

create function arena_book_with_coupon(p_plan text,p_start timestamptz,p_name text,p_email text,p_phone text,
 p_instagram text,p_notes text,p_hash text,p_reference text,p_eligible boolean,p_expected int,p_payment_required boolean,p_coupon text)
 returns bookings language plpgsql set search_path=public as $$
declare b bookings; offer jsonb; charge int; package_price int;
begin
 if nullif(trim(p_coupon),'') is null then
   return arena_book_checkout(p_plan,p_start,p_name,p_email,p_phone,p_instagram,p_notes,p_hash,p_reference,p_eligible,p_expected,p_payment_required);
 end if;
 perform 1 from coupons where id=upper(trim(p_coupon)) for update;
 select arena_package_price(p) into package_price from gaming_packages p where id=p_plan and active for share;
 offer:=arena_coupon_quote(p_plan,p_coupon);
 charge:=(offer->>'total')::int;
 if charge<>p_expected then raise exception 'Coupon total changed' using errcode='22023'; end if;
 b:=arena_book_checkout(p_plan,p_start,p_name,p_email,p_phone,p_instagram,p_notes,p_hash,p_reference,p_eligible,package_price,p_payment_required);
 update bookings set coupon_id=offer->>'code',discount=discount+(offer->>'discount')::int,total=charge,
   payment_required=payment_required and charge>0,checkout_expires_at=case when charge>0 then checkout_expires_at end,
   status=case when charge=0 then 'confirmed' else status end,payment=case when charge=0 then 'received' else payment end
 where id=b.id returning * into b;
 if charge=0 then insert into booking_status_history(booking_id,status) values(b.id,'confirmed'); end if;
 return b;
end $$;
revoke execute on function arena_coupon_quote(text,text),arena_book_with_coupon(text,timestamptz,text,text,text,text,text,text,text,boolean,int,boolean,text) from public,anon,authenticated;
grant execute on function arena_coupon_quote(text,text),arena_book_with_coupon(text,timestamptz,text,text,text,text,text,text,text,boolean,int,boolean,text) to service_role;
