create table gateway_orders(
 order_id text primary key,
 booking_id uuid not null references bookings on delete cascade,
 amount int not null check(amount>0),
 state text not null default 'pending' check(state in ('pending','expired','verified','review')),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null,
 intent text not null,
 transaction_ref text,
 verified_at timestamptz,
 review_reason text,
 review_resolution text,
 method text,
 unique(transaction_ref)
);
create index gateway_orders_booking on gateway_orders(booking_id, created_at desc);
alter table gateway_orders enable row level security;
revoke all on gateway_orders from anon,authenticated;
grant select,insert,update,delete on gateway_orders to service_role;
alter table bookings add column payment_provider text not null default 'manual'
 check(payment_provider in ('manual','famgateway'));
alter table payments add column gateway_order_id text unique references gateway_orders;
alter table notifications add column link_ref text;

create function arena_gateway_prepare(p_id uuid) returns void language plpgsql set search_path=public as $$
begin
 update bookings set payment_provider='famgateway',checkout_expires_at=least(now()+interval '5 minutes',starts_at)
 where id=p_id and payment='unpaid' and status='pending' and payment_required
 and not exists(select from gateway_orders where booking_id=p_id);
 if not found then raise exception 'Checkout unavailable'; end if;
end $$;

create function arena_gateway_attach(p_id uuid,p_order text,p_amount int,p_expiry timestamptz,p_intent text) returns void language plpgsql set search_path=public as $$
declare b bookings;
begin
 select * into strict b from bookings where id=p_id for update;
 if b.payment_provider<>'famgateway' or b.payment<>'unpaid' or b.status<>'pending' or
    not exists(select from resource_reservations where booking_id=p_id) or
    exists(select from gateway_orders where booking_id=p_id) or
    p_amount<>b.total or p_expiry<=now() or p_expiry>now()+interval '6 minutes' then
   raise exception 'Gateway order cannot be attached';
 end if;
 insert into gateway_orders(order_id,booking_id,amount,expires_at,intent)
 values(p_order,p_id,p_amount,p_expiry,p_intent);
 update bookings set checkout_expires_at=least(p_expiry,b.starts_at) where id=b.id;
end $$;

create function arena_gateway_failed(p_id uuid) returns void language plpgsql set search_path=public as $$
begin
 update bookings set checkout_expires_at=now()
 where id=p_id and payment='unpaid' and status='pending'
 and not exists(select from gateway_orders where booking_id=p_id);
 perform arena_expire_checkout();
end $$;

create function arena_gateway_reconcile(p_order text,p_amount int,p_utr text,p_method text) returns text language plpgsql set search_path=public as $$
declare g gateway_orders; b bookings; desired tstzrange; reason text;
begin
 select * into strict g from gateway_orders where order_id=p_order for update;
 if g.state in ('verified','review') then return g.state; end if;
 select * into strict b from bookings where id=g.booking_id for update;
 if p_utr is null or p_utr !~ '^[0-9]{12}$' or p_method not in ('webhook','polling','staff check') then raise exception 'Invalid verification'; end if;
 if p_amount is distinct from g.amount or p_amount is distinct from b.total then reason:='Verified amount does not match invoice';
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
     insert into payments(booking_id,amount,gateway_order_id) values(b.id,p_amount,p_order);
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

revoke execute on function arena_gateway_prepare(uuid),arena_gateway_attach(uuid,text,int,timestamptz,text),arena_gateway_failed(uuid),arena_gateway_reconcile(text,int,text,text) from public,anon,authenticated;
grant execute on function arena_gateway_prepare(uuid),arena_gateway_attach(uuid,text,int,timestamptz,text),arena_gateway_failed(uuid),arena_gateway_reconcile(text,int,text,text) to service_role;

create function arena_prevent_gateway_utr() returns trigger language plpgsql set search_path=public as $$
begin
 if new.payment_provider='famgateway' and new.upi_state='submitted' then
   raise exception 'FamGateway orders require provider verification';
 end if;
 return new;
end $$;
create trigger gateway_only_verification before update on bookings for each row execute function arena_prevent_gateway_utr();
revoke execute on function arena_prevent_gateway_utr() from public,anon,authenticated;
