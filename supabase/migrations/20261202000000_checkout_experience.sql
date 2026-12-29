alter table gateway_orders add column checkout_checked_at timestamptz;
alter table bookings
  add column delivery_preference text check (delivery_preference in ('email','whatsapp','both')),
  add column archived_at timestamptz;

create table ticket_deliveries (
  booking_id uuid not null references bookings on delete cascade,
  channel text not null check (channel in ('email','whatsapp')),
  state text not null default 'pending' check (state in ('pending','sending','sent','failed')),
  attempts int not null default 0,
  next_attempt_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  claim_id uuid,
  primary key (booking_id,channel)
);
create index ticket_deliveries_due on ticket_deliveries(next_attempt_at) where state in ('pending','sending');
alter table ticket_deliveries enable row level security;
revoke all on ticket_deliveries from public,anon,authenticated;
grant select,insert,update on ticket_deliveries to service_role;

create function arena_book_with_delivery(p_plan text,p_start timestamptz,p_name text,p_email text,p_phone text,
 p_instagram text,p_notes text,p_hash text,p_reference text,p_eligible boolean,p_expected int,
 p_payment_required boolean,p_coupon text,p_delivery text,p_automated boolean)
 returns bookings language plpgsql set search_path=public as $$
declare b bookings;
begin
 if p_delivery not in ('email','whatsapp','both') or p_delivery is null then
  raise exception 'Invalid delivery preference';
 end if;
 b:=arena_book_with_coupon(p_plan,p_start,p_name,p_email,p_phone,p_instagram,p_notes,p_hash,
    p_reference,p_eligible,p_expected,p_payment_required,p_coupon);
 update bookings set delivery_preference=p_delivery where id=b.id returning * into b;
 if p_automated then
   insert into ticket_deliveries(booking_id,channel)
   select b.id,channel from unnest(array['email','whatsapp']) as channel where p_delivery in (channel,'both');
 end if;
 return b;
end $$;

create function arena_claim_ticket_delivery(p_booking uuid,p_email boolean,p_whatsapp boolean)
returns table(booking_id uuid,channel text,claim_id uuid,attempts int,reference text,email text,phone text,tracking_hash text)
language plpgsql set search_path=public as $$
begin
 -- A provider might already have accepted a message before the worker lost
 -- its lease. WhatsApp has no request deduplication key, so offer the fallback.
 update ticket_deliveries d set state='failed',claim_id=null
 where d.channel='whatsapp' and d.state='sending' and d.next_attempt_at<=now()
   and (p_booking is null or d.booking_id=p_booking);
 return query
 with due as (
   select delivery.booking_id,delivery.channel from ticket_deliveries delivery
   join bookings b on b.id=delivery.booking_id
   join gaming_tickets t on t.booking_id=b.id
   where (p_booking is null or b.id=p_booking)
     and ((delivery.channel='email' and p_email) or (delivery.channel='whatsapp' and p_whatsapp))
     and (delivery.state='pending' or (delivery.state='sending' and delivery.channel='email'))
     and delivery.attempts<4 and delivery.next_attempt_at<=now()
     and delivery.created_at>now()-interval '3 days'
     and b.payment='received' and b.status in ('confirmed','ready','rescheduled','started')
     and t.redeemed_at is null and t.expires_at>now()
   order by delivery.next_attempt_at limit 12 for update of delivery skip locked
 ), claimed as (
   update ticket_deliveries d set state='sending', attempts=d.attempts+1,
     claim_id=gen_random_uuid(),next_attempt_at=now()+interval '2 minutes'
   from due where d.booking_id=due.booking_id and d.channel=due.channel returning d.*
 )
 select c.booking_id,c.channel,c.claim_id,c.attempts,b.reference,b.email,b.phone,b.tracking_hash
 from claimed c join bookings b on b.id=c.booking_id;
end $$;

-- Customer polling can read local state as often as needed. Only one reader may
-- make a fallback provider request per order in each five-second window.
create function arena_claim_checkout_check(p_order text) returns boolean
language sql set search_path=public as $$
 with claimed as (
   update gateway_orders set checkout_checked_at=now()
   where order_id=p_order and state in ('pending','expired')
     and (checkout_checked_at is null or checkout_checked_at<=now()-interval '5 seconds')
   returning 1
 )
 select exists(select from claimed);
$$;

create function arena_archive_bookings(p_ids uuid[],p_archive boolean,p_actor uuid) returns int
language plpgsql set search_path=public as $$
declare changed int; b bookings;
begin
 if coalesce(cardinality(p_ids),0) not between 1 and 50 or p_archive is null or
   not exists(select from profiles where id=p_actor and role='admin') then
   raise exception 'Invalid archive request';
 end if;
 changed:=0;
 for b in select * from bookings where id=any(p_ids) order by id for update loop
   if p_archive then
     if b.archived_at is not null or b.status not in ('expired','cancelled','rejected','no-show')
       or b.payment<>'unpaid' or b.upi_state='submitted'
       or exists(select from gateway_orders where booking_id=b.id and state in ('pending','review','verified'))
       or exists(select from payments where booking_id=b.id) then
       raise exception 'Only closed unpaid bookings without payment activity can be archived';
     end if;
   elsif b.archived_at is null then
     raise exception 'Booking is not archived';
   end if;
   update bookings set archived_at=case when p_archive then now() end where id=b.id;
   insert into audit_logs(actor,action,target) values
     (p_actor,case when p_archive then 'archive booking' else 'restore booking' end,b.reference);
   changed:=changed+1;
 end loop;
 if changed<>cardinality(p_ids) then raise exception 'Booking selection changed'; end if;
 return changed;
end $$;

revoke execute on function arena_book_with_delivery(text,timestamptz,text,text,text,text,text,text,text,boolean,int,boolean,text,text,boolean),
 arena_claim_ticket_delivery(uuid,boolean,boolean), arena_claim_checkout_check(text),
 arena_archive_bookings(uuid[],boolean,uuid) from public,anon,authenticated;
grant execute on function arena_book_with_delivery(text,timestamptz,text,text,text,text,text,text,text,boolean,int,boolean,text,text,boolean),
 arena_claim_ticket_delivery(uuid,boolean,boolean), arena_claim_checkout_check(text),
 arena_archive_bookings(uuid[],boolean,uuid) to service_role;

create function arena_ticket_scan(p_code text,p_redeem boolean,p_override text,p_actor uuid) returns jsonb
language plpgsql set search_path=public as $$
declare t gaming_tickets; b bookings; desired tstzrange; current_period tstzrange; started timestamptz:=clock_timestamp();
 state text:='valid'; reason text; until timestamptz;
begin
 select * into b from bookings where reference=upper(p_code)
   or id=(select booking_id from gaming_tickets where code=p_code) for update;
 if not found then return jsonb_build_object('state','invalid'); end if;
 select * into t from gaming_tickets where booking_id=b.id for update;
 if b.status in ('cancelled','rejected','no-show') or b.payment='refunded' then state:='cancelled';
 elsif b.payment<>'received' then state:='unpaid';
 elsif t.booking_id is null then state:='invalid';
 elsif t.redeemed_at is not null or b.status in ('started','completed') then state:='redeemed';
 elsif b.status not in ('confirmed','ready','rescheduled','expired') then state:='wrong_time';
 else
   reason:=case
     when t.expires_at<=started then 'ticket_expired'
     when b.ends_at<=started or b.status='expired' then 'too_late'
     when started<b.starts_at then 'too_early'
   end;
   if reason is not null and (
     not p_redeem or p_override is distinct from reason or
     not exists(select from profiles where id=p_actor and role='admin')
   ) then
     return jsonb_build_object('state','outside_window','reason',reason,'reference',b.reference,
       'name',b.name,'plan',b.plan_name,'minutes',b.minutes,'starts_at',b.starts_at,'ends_at',b.ends_at);
   end if;
   until:=started+make_interval(mins=>b.minutes);
   select period into current_period from resource_reservations where booking_id=b.id for update;
   desired:=arena_period(started,b.platform,b.minutes);
   if current_period is not null and current_period @> tstzrange(started,until,'[)') then desired:=current_period; end if;
   if desired is null or (current_period is null and reason is null) or
     exists(select from resource_reservations where (booking_id is distinct from b.id) and period && desired)
     or exists(select from bookings where id<>b.id and status='started' and (session_end>started or session_paused_at is not null)) then
      state:='resource_unavailable';
   elsif p_redeem then
     begin
       if current_period is null then
         insert into resource_reservations(booking_id,period,kind) values(b.id,desired,'booking');
       else
         update resource_reservations set period=desired where booking_id=b.id;
       end if;
       update gaming_tickets set redeemed_at=started,redeemed_by=p_actor where booking_id=b.id;
       update bookings set status='started',session_start=started,session_end=until where id=b.id;
       insert into booking_status_history(booking_id,status) values(b.id,'started');
       insert into audit_logs(actor,action,target) values(p_actor,case when reason is not null then 'override ticket window: '||reason else 'redeem ticket' end,b.reference);
       state:='activated';
     exception when exclusion_violation then
       state:='resource_unavailable';
     end;
   end if;
 end if;
 return jsonb_build_object('state',state,'reason',reason,'reference',b.reference,'name',b.name,'plan',b.plan_name,'platform',b.platform,
   'minutes',b.minutes,'starts_at',b.starts_at,'ends_at',b.ends_at,'session_end',case when state='activated' then until else b.session_end end);
end $$;

revoke execute on function arena_ticket_scan(text,boolean,text,uuid) from public,anon,authenticated;
grant execute on function arena_ticket_scan(text,boolean,text,uuid) to service_role;

-- A valid late gateway settlement can recover a previously expired booking.
-- Restore it to the staff queue when its payment is recorded.
create function arena_restore_paid_booking() returns trigger
language plpgsql set search_path=public as $$
begin
 if old.archived_at is not null and new.payment='received' and old.payment<>'received' then
   new.archived_at:=null;
   insert into audit_logs(action,target) values('restore booking on verified payment',new.reference);
 end if;
 return new;
end $$;
create trigger restore_paid_booking before update of payment on bookings
for each row execute function arena_restore_paid_booking();
revoke execute on function arena_restore_paid_booking() from public,anon,authenticated;
