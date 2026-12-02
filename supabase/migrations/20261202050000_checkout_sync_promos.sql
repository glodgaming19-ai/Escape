alter table bookings add column checkout_replaced boolean not null default false;

-- Provider orders remain available for signed webhook and scheduled reconciliation.
-- Closing the local checkout only changes the booking's ability to accept payment.
create function arena_close_booking_checkout() returns trigger
language plpgsql set search_path=public as $$
begin
 if new.status in ('cancelled','rejected','expired','no-show') or new.payment='refunded' then
   if new.checkout_expires_at is not null then
     new.checkout_expires_at:=least(new.checkout_expires_at,now());
   end if;
 end if;
 return new;
end $$;
create trigger arena_close_booking_checkout before update of status,payment on bookings
 for each row execute function arena_close_booking_checkout();

create function arena_staff_booking_change(p_id uuid,p_action text,p_actor uuid,p_expected_payment text default null)
returns void language plpgsql set search_path=public as $$
declare current_payment text;
begin
 if not exists(select 1 from profiles where id=p_actor and role='admin') then
   raise exception 'Admin required' using errcode='42501';
 end if;
 if p_action in ('cancelled','rejected','expired','no-show') then
   -- Keep the same lock order as the underlying status operation.
   perform 1 from website_settings where id=1 for share;
   select payment into strict current_payment from bookings where id=p_id for update;
   if current_payment is distinct from coalesce(p_expected_payment,'unpaid') then
     raise exception 'Booking payment changed' using errcode='P1605';
   end if;
 end if;
 perform arena_admin_booking(p_id,p_action,p_actor,null);
end $$;

create function arena_supersede_checkout(p_hash text) returns void
language plpgsql set search_path=public as $$
declare b bookings;
begin
 select * into b from bookings where tracking_hash=p_hash for update;
 if not found or b.payment<>'unpaid' or not b.payment_required or
    b.status not in ('pending','under review') or b.upi_state='submitted' or
    b.checkout_expires_at is null or b.checkout_expires_at<=now() or
    exists(select 1 from gateway_orders where booking_id=b.id and purpose='booking' and state in ('verified','review')) then
   raise exception 'This checkout can no longer be replaced' using errcode='P1605';
 end if;
 update bookings set status='cancelled',checkout_replaced=true where id=b.id;
 delete from resource_reservations where booking_id=b.id;
 insert into booking_status_history(booking_id,status) values(b.id,'cancelled');
 insert into audit_logs(action,target) values('customer replaced checkout to change promo code',b.reference);
end $$;

create or replace function arena_claim_checkout_check(p_order text) returns boolean
language sql set search_path=public as $$
 with claimed as (
   update gateway_orders g set checkout_checked_at=now()
   where g.order_id=p_order and g.state in ('pending','expired')
     and (g.checkout_checked_at is null or g.checkout_checked_at<=now()-interval '5 seconds')
     and (g.purpose='extension' or (g.state='pending' and exists (
       select 1 from bookings b where b.id=g.booking_id and b.payment='unpaid'
         and b.payment_required and b.payment_provider='famgateway'
         and b.upi_state is distinct from 'submitted'
         and b.status in ('pending','under review') and b.checkout_expires_at>now()
     )))
   returning 1
 )
 select exists(select from claimed);
$$;

alter table coupons add column archived_at timestamptz,
 add constraint coupon_archive_inactive check (archived_at is null or not active);

create function arena_coupon_uses(p_code text) returns bigint
language sql stable set search_path=public as $$
 select count(*) from bookings where coupon_id=p_code and (
   payment in ('received','refunded') or
   (status not in ('expired','cancelled','rejected','no-show') and
     (checkout_expires_at is null or checkout_expires_at>now() or upi_state='submitted'))
 );
$$;

create or replace function arena_coupon_quote(p_plan text,p_code text) returns jsonb
language plpgsql set search_path=public as $$
declare v coupons; p gaming_packages; due int; discount int; reason text;
begin
 select * into p from gaming_packages where id=p_plan and active;
 select * into v from coupons where id=upper(trim(p_code)) for share;
 due:=arena_package_price(p);
 reason:=case
   when v.id is null then 'invalid'
   when v.archived_at is not null then 'archived'
   when not v.active then 'inactive'
   when v.expires_at<=now() then 'expired'
   when p.id is null or (v.plan_id is not null and v.plan_id<>p.id) then 'package'
   when due<v.minimum then 'minimum'
   when v.max_uses is not null and arena_coupon_uses(v.id)>=v.max_uses then 'exhausted'
 end;
 if reason is not null then raise exception 'Promo code unavailable' using errcode='22023', detail=reason; end if;
 discount:=least(due,case when v.kind='fixed' then v.value else round(due::numeric*v.value/100)::int end);
 return jsonb_build_object('code',v.id,'discount',discount,'total',due-discount);
end $$;

create function arena_coupon_catalog() returns setof jsonb
language sql stable set search_path=public as $$
 select to_jsonb(c)||jsonb_build_object('usage_count',arena_coupon_uses(c.id),
   'booking_count',(select count(*) from bookings b where b.coupon_id=c.id))
 from coupons c order by c.id;
$$;

create function arena_manage_coupon(p_code text,p_action text,p_actor uuid) returns void
language plpgsql set search_path=public as $$
declare c coupons;
begin
 if not exists(select 1 from profiles where id=p_actor and role='admin') then
   raise exception 'Admin required' using errcode='42501';
 end if;
 select * into strict c from coupons where id=p_code for update;
 case p_action
 when 'activate' then
   if c.archived_at is not null or c.expires_at<=now() then
     raise exception 'Restore the promo or change its expiry first' using errcode='P1602';
   end if;
   update coupons set active=true where id=c.id;
 when 'deactivate' then update coupons set active=false where id=c.id;
 when 'archive' then update coupons set active=false,archived_at=coalesce(archived_at,now()) where id=c.id;
 when 'restore' then update coupons set archived_at=null,active=false where id=c.id and archived_at is not null;
 when 'delete' then
   if exists(select 1 from bookings where coupon_id=c.id) then
     raise exception 'Booking history references this promo' using errcode='P1601';
   end if;
   delete from coupons where id=c.id;
 else raise exception 'Invalid promo action';
 end case;
 insert into audit_logs(actor,action,target) values(p_actor,'promo '||p_action,c.id);
end $$;

create function arena_lock_booking_coupon() returns trigger
language plpgsql set search_path=public as $$
begin
 if new.coupon_id is distinct from old.coupon_id and
   (old.coupon_id is not null or exists(select 1 from gateway_orders where booking_id=old.id and purpose='booking')) then
   raise exception 'A booking can use one promo and an initialized payment amount is fixed' using errcode='22023';
 end if;
 return new;
end $$;
create trigger arena_lock_booking_coupon before update of coupon_id on bookings
 for each row execute function arena_lock_booking_coupon();

revoke execute on function arena_close_booking_checkout(),arena_lock_booking_coupon() from public,anon,authenticated;
revoke execute on function arena_staff_booking_change(uuid,text,uuid,text),arena_supersede_checkout(text),
 arena_coupon_uses(text),arena_coupon_catalog(),arena_manage_coupon(text,text,uuid) from public,anon,authenticated;
grant execute on function arena_staff_booking_change(uuid,text,uuid,text),arena_supersede_checkout(text),
 arena_coupon_uses(text),arena_coupon_catalog(),arena_manage_coupon(text,text,uuid) to service_role;

create or replace function arena_front_desk_book(p jsonb,p_actor uuid)
returns bookings language plpgsql set search_path=public as $$
declare pack gaming_packages; b bookings; c uuid; e text:=lower(nullif(p->>'email',''));
 start_at timestamptz:=(p->>'start')::timestamptz; selected_slot jsonb; mins int;
 due int; discount_value int:=coalesce((p->>'discount')::int,0); extra int:=coalesce((p->>'extra')::int,0);
 delivery_channel text:=nullif(p->>'delivery','in_person'); method text:=p->>'method';
 stage text:='admin authorization'; failure_code text; override_reason text:=nullif(trim(p->>'overrideReason'),'');
begin
 if not exists(select from profiles where id=p_actor and role='admin') then raise exception 'Admin required'; end if;
 stage:='reservation cleanup';
 perform arena_expire_checkout();
 perform 1 from website_settings where id=1 for share;
 stage:='package lookup';
 select * into pack from gaming_packages where id=p->>'plan' and active for share;
 if not found then raise exception 'Package unavailable' using errcode='P1401'; end if;
 mins:=coalesce((p->>'minutes')::int,pack.minutes);
 stage:='reservation validation';
 if override_reason is not null and length(override_reason) not between 5 and 240 then
   raise exception 'A scheduling override requires an audit reason' using errcode='22023';
 end if;
 selected_slot:=arena_availability_at(pack.id,start_at,mins,override_reason is not null);
 if selected_slot->>'state' is distinct from 'available' then
   raise exception 'Slot unavailable' using errcode='P1402';
 end if;
 stage:='booking validation';
 if e is null and nullif(p->>'phone','') is null then
   raise exception 'A mobile number or email is required' using errcode='P1606';
 end if;
 if e is not null and (length(e)>254 or e !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') then
   raise exception 'Invalid email' using errcode='P1607';
 end if;
 if (delivery_channel in ('email','both') and e is null) or
    (delivery_channel in ('whatsapp','both') and coalesce(nullif(p->>'whatsapp',''),nullif(p->>'phone','')) is null) then
   raise exception 'Delivery contact required' using errcode='P1403';
 end if;
 stage:='pricing validation';
 due:=arena_package_price(pack)-discount_value+extra;
 if discount_value<0 or extra<0 or discount_value>arena_package_price(pack)
    or (method is distinct from 'complimentary' and due<=0)
    or (p ? 'expected' and due is distinct from (p->>'expected')::int) then
   raise exception 'Invalid or changed total' using errcode='P1404';
 end if;
 stage:='payment validation';
 if method in ('cash','upi','other') and (p->>'received')::int is distinct from due then
   raise exception 'Full amount required' using errcode='P1405';
 end if;
 stage:='customer write';
 if e is not null then insert into customers(email,name) values(e,p->>'name')
   on conflict(email) do update set name=excluded.name returning id into c; end if;
 stage:='booking insert';
 insert into bookings(reference,tracking_hash,customer_id,name,email,phone,instagram,plan_id,plan_name,platform,minutes,
  base_price,discount,additional_charges,total,starts_at,ends_at,notes,internal_notes,delivery_preference,whatsapp_phone,payment_required,checkout_expires_at,booking_mode,schedule_override)
 values(p->>'reference',p->>'hash',c,p->>'name',e,p->>'phone',p->>'instagram',pack.id,pack.name,pack.platform,mins,
  pack.price,pack.price-arena_package_price(pack)+discount_value,extra,due,start_at,start_at+make_interval(mins=>mins),
  p->>'notes',p->>'internal',delivery_channel,p->>'whatsapp',method is not distinct from 'famgateway',
  case when method='famgateway' then least(start_at,now()+interval '5 minutes') end,pack.booking_mode,override_reason is not null) returning * into b;
 stage:='reservation insert';
 insert into resource_reservations(booking_id,period,kind) values(b.id,(selected_slot->>'period')::tstzrange,'booking');
 stage:='booking history';
 insert into booking_status_history(booking_id,status) values(b.id,'pending');
 stage:='delivery queue';
 if (p->>'automated')::boolean and (p->>'deliveryConsent')::boolean then
   insert into ticket_deliveries(booking_id,channel)
    select b.id,x from unnest(array['email','whatsapp']) x where delivery_channel in (x,'both');
 end if;
 stage:='offline payment and ticket';
 if method in ('cash','upi','other','complimentary') then
   perform arena_record_offline_payment(b.id,p_actor,method,(p->>'received')::int,nullif(p->>'utr',''),p->>'paymentNote');
 end if;
 stage:='booking audit';
 insert into audit_logs(actor,action,target) values(p_actor,'front desk booking',b.reference);
 if override_reason is not null then
   insert into audit_logs(actor,action,target) values(p_actor,'booking schedule override · '||override_reason,b.reference);
 end if;
 stage:='booking result';
 select * into strict b from bookings where id=b.id;
 return b;
exception when others then
 get stacked diagnostics failure_code=returned_sqlstate;
 raise exception 'Front desk booking failed' using errcode=failure_code, detail=case when failure_code='P1402' then coalesce(selected_slot->>'reason',stage) else stage end;
end $$;
