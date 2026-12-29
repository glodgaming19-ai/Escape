create table extension_requests(
 id uuid primary key default gen_random_uuid(),
 booking_id uuid not null references bookings on delete cascade,
 hold_id uuid references resource_reservations on delete set null,
 token_hash text not null unique,
 minutes int not null check(minutes>0),
 amount int not null check(amount>0),
 prior_end timestamptz not null,
 new_end timestamptz not null,
 expires_at timestamptz not null default now()+interval '5 minutes',
 state text not null default 'pending' check(state in ('pending','expired','verified','review')),
 unique(hold_id)
);
create unique index active_booking_extension on extension_requests(booking_id) where state='pending';
alter table extension_requests enable row level security;
revoke all on extension_requests from anon,authenticated;
grant select,insert,update,delete on extension_requests to service_role;
alter table gateway_orders add column purpose text not null default 'booking' check(purpose in ('booking','extension')),
 add column extension_id uuid unique references extension_requests;
alter table giveaway_draws add column booking_id uuid unique references bookings;

create function arena_expire_extensions() returns void language plpgsql set search_path=public as $$
begin
 update gateway_orders set state='expired' where state='pending' and expires_at<=now();
 update extension_requests set state='expired' where state='pending' and expires_at<=now();
 delete from resource_reservations where id in (select hold_id from extension_requests where state in ('expired','review'));
end $$;

create function arena_offer_extension(p_id uuid,p_plan text,p_hash text,p_actor uuid) returns jsonb language plpgsql set search_path=public as $$
declare b bookings; p gaming_packages; e extension_requests;r tstzrange; proposed tstzrange; finish timestamptz; due int; hold uuid;
begin
 perform arena_expire_extensions();
 select * into strict b from bookings where id=p_id for update;
 select * into strict p from gaming_packages where id=p_plan and active and platform=b.platform for share;
 due:=arena_package_price(p);
 if b.status<>'started' or b.payment<>'received' or b.session_paused_at is not null
   or b.session_end<=now()+interval '5 minutes' or due<=0 then raise exception 'Extension unavailable'; end if;
 finish:=b.session_end+make_interval(mins=>p.minutes);
 proposed:=arena_period(b.session_start,b.platform,ceil(extract(epoch from finish-b.session_start)/60)::int);
 select period into strict r from resource_reservations where booking_id=b.id for update;
 if proposed is null then raise exception 'Extension exceeds operating availability'; end if;
 if upper(proposed)>upper(r) then
   insert into resource_reservations(period,kind) values(tstzrange(upper(r),upper(proposed),'[)'),'blocked') returning id into hold;
 end if;
 insert into extension_requests(booking_id,hold_id,token_hash,minutes,amount,prior_end,new_end)
 values(b.id,hold,p_hash,p.minutes,due,b.session_end,finish) returning * into e;
 insert into audit_logs(actor,action,target) values(p_actor,'extension payment requested',b.reference);
 return jsonb_build_object('id',e.id,'amount',e.amount);
end $$;

create function arena_attach_extension(p_id uuid,p_order text,p_expiry timestamptz,p_intent text) returns void language plpgsql set search_path=public as $$
declare e extension_requests;
begin
 select * into strict e from extension_requests where id=p_id for update;
 if e.state<>'pending' or p_expiry<=now() or p_expiry>now()+interval '6 minutes' or e.prior_end<=p_expiry then raise exception 'Invalid extension hold'; end if;
 insert into gateway_orders(order_id,booking_id,amount,expires_at,intent,purpose,extension_id)
 values(p_order,e.booking_id,e.amount,p_expiry,p_intent,'extension',e.id);
 update extension_requests set expires_at=p_expiry where id=e.id;
end $$;

create function arena_reconcile_extension(p_order text,p_amount int,p_utr text,p_method text) returns text language plpgsql set search_path=public as $$
declare g gateway_orders; e extension_requests; b bookings; r tstzrange; proposed tstzrange; reason text;
begin
 select * into strict g from gateway_orders where order_id=p_order for update;
 select * into strict e from extension_requests where id=g.extension_id for update;
 select * into strict b from bookings where id=g.booking_id for update;
 if g.state in ('verified','review') then return g.state; end if;
 if p_amount is distinct from e.amount then reason:='Verified extension amount does not match';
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
       update bookings set session_end=e.new_end,minutes=minutes+e.minutes,additional_charges=additional_charges+p_amount,total=total+p_amount where id=b.id;
       insert into payments(booking_id,amount,gateway_order_id) values(b.id,p_amount,g.order_id);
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

create function arena_prize_booking(p_draw uuid,p_start timestamptz,p_end timestamptz,p_actor uuid,p_hash text,p_reference text) returns void
language plpgsql set search_path=public as $$
declare d giveaway_draws; e giveaway_entries; b bookings; offered tstzrange; minutes int;
begin
 select * into strict d from giveaway_draws where id=p_draw for update;
 select * into strict e from giveaway_entries where id=d.entry_id for share;
 minutes:=floor(extract(epoch from p_end-p_start)/60)::int;
 if d.confirmed or e.status<>'verified' or p_start<=now() or p_end<=p_start or minutes<>1440 then raise exception 'Prize requires a valid 24-hour slot'; end if;
 offered:=arena_period(p_start,'ps5',minutes);
 if offered is null then raise exception 'Prize slot unavailable'; end if;
 insert into bookings(reference,tracking_hash,name,email,plan_name,platform,minutes,base_price,discount,total,starts_at,ends_at,status,payment)
 values(p_reference,p_hash,e.name,e.email,'Lucky draw prize','ps5',minutes,0,0,0,p_start,p_end,'confirmed','received') returning * into b;
 insert into resource_reservations(booking_id,period,kind) values(b.id,offered,'giveaway');
 update giveaway_draws set confirmed=true,booking_id=b.id where id=d.id;
 insert into booking_status_history(booking_id,status) values(b.id,'confirmed');
 insert into audit_logs(actor,action,target) values(p_actor,'issued complimentary prize ticket',b.reference);
end $$;

revoke execute on function arena_expire_extensions(),arena_offer_extension(uuid,text,text,uuid),arena_attach_extension(uuid,text,timestamptz,text),
arena_reconcile_extension(text,int,text,text),arena_prize_booking(uuid,timestamptz,timestamptz,uuid,text,text) from public,anon,authenticated;
grant execute on function arena_expire_extensions(),arena_offer_extension(uuid,text,text,uuid),arena_attach_extension(uuid,text,timestamptz,text),
arena_reconcile_extension(text,int,text,text),arena_prize_booking(uuid,timestamptz,timestamptz,uuid,text,text) to service_role;

create or replace function arena_gateway_reconcile(p_order text,p_amount int,p_utr text,p_method text) returns text language plpgsql set search_path=public as $$
declare g gateway_orders; b bookings; desired tstzrange; reason text;
begin
 select * into strict g from gateway_orders where order_id=p_order for update;
 if g.purpose='extension' then
   if p_utr is null or p_utr !~ '^[0-9]{12}$' or p_method not in ('webhook','polling','staff check') then raise exception 'Invalid verification'; end if;
   return arena_reconcile_extension(p_order,p_amount,p_utr,p_method);
 end if;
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

create function arena_publish_winner(p_id uuid,p_message text,p_actor uuid) returns void language plpgsql set search_path=public as $$
declare d giveaway_draws;
begin
 perform 1 from website_settings where id=1 for update;
 select * into strict d from giveaway_draws where id=p_id for update;
 if not d.confirmed or d.booking_id is null or char_length(trim(p_message)) not between 3 and 300 then
   raise exception 'Prize ticket and announcement required';
 end if;
 update website_settings set value=value||jsonb_build_object('giveaway',
   coalesce(value->'giveaway','{}')||jsonb_build_object('announcement',trim(p_message))) where id=1;
 update giveaway_draws set announced=true where id=p_id;
 insert into audit_logs(actor,action,target) values(p_actor,'published prize winner',p_id::text);
end $$;
revoke execute on function arena_publish_winner(uuid,text,uuid) from public,anon,authenticated;
grant execute on function arena_publish_winner(uuid,text,uuid) to service_role;
