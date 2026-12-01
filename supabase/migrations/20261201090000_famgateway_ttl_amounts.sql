-- Keep the invoice amount and the exact bank-routing amount separately.
-- NULL payable_amount identifies a legacy order with no adjustment.
alter table gateway_orders add column payable_amount int
  check (payable_amount between amount and amount + 99);
alter table gateway_checkout_attempts add column order_timing jsonb;

create or replace function arena_gateway_attach(p_id uuid,p_order text,p_amount int,p_expiry timestamptz,p_intent text) returns void language plpgsql set search_path=public as $$
declare b bookings;
begin
 if p_expiry is null or p_expiry<=now() then
   raise exception 'Gateway expiration elapsed before attachment' using errcode='P4101';
 end if;
 if p_expiry>now()+interval '11 minutes' then
   raise exception 'Gateway expiration exceeds database window' using errcode='P4102';
 end if;
 select * into strict b from bookings where id=p_id for update;
 if b.payment_provider<>'famgateway' or b.payment<>'unpaid' or b.status<>'pending' or
    not exists(select from resource_reservations where booking_id=p_id) or
    exists(select from gateway_orders where booking_id=p_id) or
    p_amount<>b.total or b.starts_at<=now() then
   raise exception 'Gateway order cannot be attached';
 end if;
 insert into gateway_orders(order_id,booking_id,amount,expires_at,intent)
 values(p_order,p_id,p_amount,p_expiry,p_intent);
 update bookings set checkout_expires_at=least(p_expiry,b.starts_at) where id=b.id;
end $$;

create or replace function arena_attach_extension(p_id uuid,p_order text,p_expiry timestamptz,p_intent text) returns void language plpgsql set search_path=public as $$
declare e extension_requests;
begin
 if p_expiry is null or p_expiry<=now() then
   raise exception 'Gateway expiration elapsed before attachment' using errcode='P4101';
 end if;
 if p_expiry>now()+interval '11 minutes' then
   raise exception 'Gateway expiration exceeds database window' using errcode='P4102';
 end if;
 select * into strict e from extension_requests where id=p_id for update;
 if e.state<>'pending' or e.prior_end<=now() then raise exception 'Invalid extension hold'; end if;
 insert into gateway_orders(order_id,booking_id,amount,expires_at,intent,purpose,extension_id)
 values(p_order,e.booking_id,e.amount,p_expiry,p_intent,'extension',e.id);
 update extension_requests set expires_at=least(p_expiry,e.prior_end) where id=e.id;
end $$;

create or replace function arena_checkout_attach(p_attempt uuid, p_expiry timestamptz, p_intent text, p_payable int)
returns void language plpgsql set search_path=public as $$
declare a gateway_checkout_attempts; due int;
begin
  select * into strict a from gateway_checkout_attempts where id=p_attempt for update;
  if a.state='attached' then return; end if;
  if a.state<>'identified' or a.provider_order_id is null then
    raise exception 'Checkout attempt is not ready';
  end if;
  if p_payable is null or p_payable not between a.amount and a.amount+99 then
    raise exception 'Invalid checkout routing amount';
  end if;
  if a.purpose='booking' then
    perform arena_gateway_attach(a.target_id,a.provider_order_id,a.amount,p_expiry,p_intent);
  else
    select e.amount into strict due from extension_requests e where id=a.target_id for update;
    if due<>a.amount then raise exception 'Extension amount changed'; end if;
    perform arena_attach_extension(a.target_id,a.provider_order_id,p_expiry,p_intent);
  end if;
  update gateway_orders set payable_amount=p_payable where order_id=a.provider_order_id;
  update gateway_checkout_attempts set state='attached', stage='ready' where id=a.id;
end $$;

-- A paid result for an adjusted order must explicitly attest to both values.
create function arena_gateway_amount_matches(g gateway_orders,p_amount int,p_payable int)
returns boolean language sql immutable set search_path=public as $$
 select case when coalesce(g.payable_amount,g.amount)=g.amount then
   coalesce(p_amount,p_payable)=g.amount and
   (p_payable is null or p_payable=g.amount)
 else p_amount=g.amount and p_payable=g.payable_amount end is true;
$$;

create or replace function arena_reconcile_extension_amounts(p_order text,p_amount int,p_payable int,p_utr text,p_method text) returns text language plpgsql set search_path=public as $$
declare g gateway_orders; e extension_requests; b bookings; r tstzrange; proposed tstzrange; reason text;
begin
 select * into strict g from gateway_orders where order_id=p_order for update;
 if g.purpose<>'extension' or p_utr is null or p_utr !~ '^[0-9]{12}$'
   or p_method not in ('webhook','polling','staff check') then raise exception 'Invalid extension verification'; end if;
 select * into strict e from extension_requests where id=g.extension_id for update;
 select * into strict b from bookings where id=g.booking_id for update;
 if g.state in ('verified','review') then return g.state; end if;
 if g.amount is distinct from e.amount or not arena_gateway_amount_matches(g,p_amount,p_payable) then reason:='Verified extension amounts do not match checkout';
 elsif exists(select from gateway_orders where transaction_ref=p_utr and order_id<>g.order_id)
   or exists(select from bookings where upi_reference=p_utr and upi_state='verified') then reason:='Transaction was already used';
 elsif b.status<>'started' or b.payment<>'received' or b.session_paused_at is not null or
   b.session_end is distinct from e.prior_end or b.session_end<=now() then reason:='Session has changed since the extension was offered';
 else
   proposed:=arena_period(b.session_start,b.platform,ceil(extract(epoch from e.new_end-b.session_start)/60)::int);
   select period into r from resource_reservations where booking_id=b.id for update;
   if proposed is null or r is null then reason:='Extension no longer fits operating availability';
   else
     begin
       delete from resource_reservations where id=e.hold_id;
       update resource_reservations set period=tstzrange(lower(r),greatest(upper(r),upper(proposed)),'[)') where booking_id=b.id;
       update gateway_orders set state='verified',transaction_ref=p_utr,verified_at=now(),method=p_method where order_id=g.order_id;
       update extension_requests set state='verified' where id=e.id;
       update bookings set session_end=e.new_end,minutes=minutes+e.minutes,additional_charges=additional_charges+g.amount,total=total+g.amount where id=b.id;
       insert into payments(booking_id,amount,gateway_order_id) values(b.id,g.amount,g.order_id);
       insert into booking_status_history(booking_id,status) values(b.id,'session extended');
       insert into audit_logs(action,target) values('paid extension verified',b.reference);
       insert into notifications(message,link_ref) values('Paid extension verified: '||b.reference,b.reference);
       return 'verified';
     exception when exclusion_violation then reason:='Extension overlaps another reservation';
       when unique_violation then reason:='Transaction was already used';
     end;
   end if;
 end if;
 update gateway_orders set state='review',review_reason=reason,verified_at=now(),method=p_method where order_id=p_order;
 update extension_requests set state='review' where id=e.id;
 delete from resource_reservations where id=e.hold_id;
 insert into notifications(message,link_ref) values('Extension payment requires review: '||b.reference,b.reference);
 return 'review';
end $$;

create or replace function arena_gateway_reconcile_amounts(p_order text,p_amount int,p_payable int,p_utr text,p_method text) returns text language plpgsql set search_path=public as $$
declare g gateway_orders; b bookings; desired tstzrange; reason text;
begin
 select * into strict g from gateway_orders where order_id=p_order for update;
 if g.purpose='extension' then
   if p_utr is null or p_utr !~ '^[0-9]{12}$' or p_method not in ('webhook','polling','staff check') then raise exception 'Invalid verification'; end if;
   return arena_reconcile_extension_amounts(p_order,p_amount,p_payable,p_utr,p_method);
 end if;
 if g.state in ('verified','review') then return g.state; end if;
 select * into strict b from bookings where id=g.booking_id for update;
 if p_utr is null or p_utr !~ '^[0-9]{12}$' or p_method not in ('webhook','polling','staff check') then raise exception 'Invalid verification'; end if;
 if g.amount is distinct from b.total or not arena_gateway_amount_matches(g,p_amount,p_payable) then reason:='Verified amounts do not match checkout';
 elsif b.payment<>'unpaid' or b.payment_provider<>'famgateway' or b.status not in ('pending','under review','expired') then reason:='Booking is no longer payable';
 elsif b.starts_at<=now() then reason:='Payment verified after the scheduled start';
 elsif exists(select 1 from gateway_orders where transaction_ref=p_utr and order_id<>p_order)
  or exists(select 1 from bookings where upi_reference=p_utr and upi_state='verified') then reason:='Transaction was already used';
 else
   begin
     if not exists(select from resource_reservations where booking_id=b.id) then
       desired:=arena_period(b.starts_at,b.platform,b.minutes);
       if desired is null then raise exception 'Slot outside availability' using errcode='22023'; end if;
       insert into resource_reservations(booking_id,period,kind) values(b.id,desired,'booking');
     end if;
     update gateway_orders set state='verified',transaction_ref=p_utr,verified_at=now(),method=p_method where order_id=p_order;
     update bookings set payment='received',status='confirmed',upi_state='verified',upi_reference=p_utr where id=b.id;
     insert into payments(booking_id,amount,gateway_order_id) values(b.id,g.amount,p_order);
     insert into booking_status_history(booking_id,status) values(b.id,'confirmed');
     insert into notifications(message,link_ref) values('FamGateway payment verified: '||b.reference,b.reference);
     return 'verified';
   exception when exclusion_violation then reason:='Late payment. The slot has been reserved again';
     when unique_violation then reason:='Transaction was already used';
     when invalid_parameter_value then reason:='Slot is no longer available';
   end;
 end if;
 update gateway_orders set state='review',review_reason=reason,verified_at=now(),method=p_method,
   transaction_ref=case when not exists(select 1 from gateway_orders where transaction_ref=p_utr) and reason<>'Transaction was already used' then p_utr end
 where order_id=p_order;
 insert into notifications(message,link_ref) values('Payment requires reconciliation: '||b.reference,b.reference);
 return 'review';
end $$;

-- Keep older deployments safe during rollout. A single amount cannot settle
-- an adjusted order through these legacy RPCs.
create or replace function arena_gateway_reconcile(p_order text,p_amount int,p_utr text,p_method text)
returns text language sql set search_path=public as $$
 select arena_gateway_reconcile_amounts(p_order,p_amount,null,p_utr,p_method);
$$;

create or replace function arena_reconcile_extension(p_order text,p_amount int,p_utr text,p_method text)
returns text language sql set search_path=public as $$
 select arena_reconcile_extension_amounts(p_order,p_amount,null,p_utr,p_method);
$$;

create function arena_gateway_mark_expired(p_order text)
returns text language plpgsql set search_path=public as $$
declare g gateway_orders;
begin
 select * into strict g from gateway_orders where order_id=p_order for update;
 if g.state in ('verified','review') then return g.state; end if;
 update gateway_orders set state='expired' where order_id=p_order and state='pending';
 if g.purpose='booking' then
   update bookings set status='expired',checkout_expires_at=least(checkout_expires_at,now())
   where id=g.booking_id and payment='unpaid' and status in ('pending','under review');
   if found then
     delete from resource_reservations where booking_id=g.booking_id;
     insert into booking_status_history(booking_id,status) values (g.booking_id,'expired');
   end if;
 else
   with released as (
     update extension_requests set state='expired',expires_at=least(expires_at,now())
     where id=g.extension_id and state='pending' returning hold_id
   )
   delete from resource_reservations where id in (select hold_id from released);
 end if;
 return 'expired';
end $$;

revoke execute on function arena_checkout_attach(uuid,timestamptz,text,int),
  arena_gateway_amount_matches(gateway_orders,int,int),
  arena_gateway_reconcile_amounts(text,int,int,text,text),
  arena_reconcile_extension_amounts(text,int,int,text,text),
  arena_gateway_mark_expired(text) from public,anon,authenticated;
grant execute on function arena_checkout_attach(uuid,timestamptz,text,int),
  arena_gateway_amount_matches(gateway_orders,int,int),
  arena_gateway_reconcile_amounts(text,int,int,text,text),
  arena_reconcile_extension_amounts(text,int,int,text,text),
  arena_gateway_mark_expired(text) to service_role;
