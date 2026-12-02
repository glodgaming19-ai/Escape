alter table gaming_packages add column booking_mode text not null default 'session'
 check (booking_mode='session' or (booking_mode='rental' and platform='ps5'));
update gaming_packages set booking_mode='rental',
 description=case when description is null or description like 'One shared display. Overnight access is available on approved dates only.%'
   then 'Take home the PS5 for 24 hours. Collect it at your selected pickup time and return it the following day.'
   else description end
 where id='ps5-24h';

alter table bookings add column booking_mode text not null default 'session'
 check (booking_mode='session' or (booking_mode='rental' and platform='ps5')),
 add column schedule_override boolean not null default false,
 add column rental_collected_at timestamptz, add column rental_returned_at timestamptz,
 add constraint arena_rental_times check (
   (rental_collected_at is null and rental_returned_at is null) or
   (booking_mode='rental' and rental_collected_at is not null and
    (rental_returned_at is null or rental_returned_at>=rental_collected_at))
 );
create index arena_console_in_custody on bookings(ends_at)
 where rental_collected_at is not null and rental_returned_at is null;

-- One reservation per booking. Each range represents a physical resource:
-- 1 PS5, 2 PC, 3 shared display. Unassigned blocks cover all equipment.
create function arena_resource_set(p_platform text,p_mode text) returns int4multirange
language sql immutable set search_path=public as $$
 select case when p_mode='rental' then '{[1,2)}'::int4multirange
 when p_platform='ps5' then '{[1,2),[3,4)}'::int4multirange
 when p_platform='pc' then '{[2,4)}'::int4multirange
 else '{[1,4)}'::int4multirange end;
$$;
alter table resource_reservations add column resources int4multirange not null default '{[1,4)}'
 check (resources <> '{}'::int4multirange and resources <@ '{[1,4)}'::int4multirange);
update resource_reservations r set resources=arena_resource_set(b.platform,b.booking_mode)
 from bookings b where b.id=r.booking_id;
update resource_reservations r set resources=arena_resource_set(b.platform,b.booking_mode)
 from extension_requests e join bookings b on b.id=e.booking_id where r.id=e.hold_id;
alter table resource_reservations drop constraint resource_reservations_resource_period_excl,
 add constraint arena_equipment_no_overlap exclude using gist (resources with &&,period with &&);

create function arena_console_away(p_period tstzrange,p_booking uuid) returns boolean
language sql stable set search_path=public as $$
 select exists(select 1 from bookings b
  where b.rental_collected_at is not null and b.rental_returned_at is null
    and b.id is distinct from p_booking
    and (b.ends_at<=statement_timestamp() or lower(p_period)<b.ends_at))
$$;

create function arena_assign_resources() returns trigger language plpgsql set search_path=public as $$
begin
 if new.booking_id is not null then
   select arena_resource_set(platform,booking_mode) into new.resources from bookings where id=new.booking_id;
 end if;
 if new.resources @> 1 then
   perform pg_advisory_xact_lock(74824032);
   if arena_console_away(new.period,new.booking_id) then
     raise exception 'PS5 has not been returned' using errcode='23P01';
   end if;
 end if;
 return new;
end $$;
create trigger arena_assign_resources before insert or update of booking_id,period,resources on resource_reservations
 for each row execute function arena_assign_resources();

create function arena_guard_rental() returns trigger language plpgsql set search_path=public as $$
begin
 if old.booking_mode<>new.booking_mode then raise exception 'The booking mode is fixed after creation'; end if;
 if new.booking_mode='session' and new.platform='ps5' and new.status='started' and old.status<>'started' then
   perform pg_advisory_xact_lock(74824032);
   if arena_console_away(tstzrange(new.session_start,new.session_end,'[)'),new.id) then
     raise exception 'PS5 has not been returned' using errcode='23P01';
   end if;
 end if;
 if old.booking_mode='rental' and (
   new.status='started' or new.session_start is not null or
   (old.rental_collected_at is not null and old.rental_returned_at is null and new.rental_returned_at is null and
    (new.payment<>'received' or new.status not in ('confirmed','ready','rescheduled') or
     new.starts_at<>old.starts_at or new.ends_at<>old.ends_at))) then
   raise exception 'Manage physical pickup and return from the rental record';
 end if;
 return new;
end $$;
create trigger arena_guard_rental before update on bookings for each row execute function arena_guard_rental();

create function arena_manage_rental(p_id uuid,p_action text,p_actor uuid) returns void
language plpgsql set search_path=public as $$
declare b bookings; at_time timestamptz;
begin
 if not exists(select 1 from profiles where id=p_actor and role='admin') then
   raise exception 'Admin required' using errcode='42501';
 end if;
 select * into strict b from bookings where id=p_id for update;
 perform pg_advisory_xact_lock(74824032);
 at_time:=clock_timestamp();
 if b.booking_mode<>'rental' or b.payment<>'received' or b.status not in ('confirmed','ready','rescheduled') then
   raise exception 'A paid rental booking is required';
 end if;
 if p_action='ready' and b.rental_collected_at is null and at_time<b.ends_at then
   if b.status='ready' then return; end if;
   update bookings set status='ready' where id=b.id;
 elsif p_action='collect' and b.rental_collected_at is null
   and at_time>=b.starts_at and at_time<b.ends_at
   and exists(select 1 from resource_reservations where booking_id=b.id)
   and not arena_console_away(tstzrange(at_time,b.ends_at,'[)'),b.id)
   and not exists(select 1 from bookings s where s.platform='ps5' and s.status='started'
     and (s.session_end>at_time or s.session_paused_at is not null)) then
   update gaming_tickets set redeemed_at=at_time,redeemed_by=p_actor where booking_id=b.id
     and redeemed_at is null and expires_at>at_time;
   if not found then raise exception 'An active pickup ticket is required'; end if;
   update bookings set rental_collected_at=at_time where id=b.id;
 elsif p_action='return' and b.rental_collected_at is not null and b.rental_returned_at is null then
   update bookings set rental_returned_at=at_time,status='completed' where id=b.id;
   delete from resource_reservations where booking_id=b.id;
 else
   raise exception 'Rental action unavailable. Check the pickup window, prior returns and console availability.';
 end if;
 insert into audit_logs(actor,action,target) values(p_actor,'rental '||p_action,b.reference);
 insert into booking_status_history(booking_id,status) values(b.id,
   case p_action when 'ready' then 'ready for pickup' when 'collect' then 'collected' else 'returned' end);
end $$;

-- For rental bookings, the period bounds the pickup day. The next-day
-- return uses its own daily window and can fall after the last pickup day.
create function arena_schedule(p_mode text) returns jsonb
language sql stable set search_path=public as $$
 select case when p_mode='rental' then jsonb_build_object(
   'start',coalesce(s->'rental'->>'start',s->>'start'),
   'end',coalesce(s->'rental'->>'end',s->>'end'),
   'open',coalesce((s->'rental'->>'pickupOpen')::int,(s->>'open')::int),
   'close',coalesce((s->'rental'->>'pickupClose')::int,(s->>'close')::int),
   'returnOpen',coalesce((s->'rental'->>'returnOpen')::int,(s->>'open')::int),
   'returnClose',coalesce((s->'rental'->>'returnClose')::int,(s->>'close')::int),
   'maxAdvance',s->'maxAdvance')
 else s end from (select value->'settings' s from website_settings where id=1) c
$$;

create function arena_schedule_day(p_day date,p_platform text,p_mode text) returns jsonb
language plpgsql stable set search_path=public as $$
declare s jsonb:=arena_schedule(p_mode); w jsonb; base jsonb:=arena_schedule('session');
        today date:=(now() at time zone 'Asia/Kolkata')::date;
begin
 w:=case when p_mode='rental' then s else arena_window(p_day,p_platform) end;
 return jsonb_build_object('day',p_day,'periodStart',s->>'start','periodEnd',s->>'end',
     'open',coalesce(w->'open',s->'open'),'close',coalesce(w->'close',s->'close'),
     'mode',p_mode,'returnOpen',w->'returnOpen','returnClose',w->'returnClose',
     'reason',case
       when p_day<(s->>'start')::date or p_day>(s->>'end')::date then 'outside_period'
       when p_day<today then 'past'
       when p_day>today+(s->>'maxAdvance')::int then 'advance_limit'
       when (base->>'paused')::boolean or (base->>'maintenance')::boolean or
         not coalesce((base->>p_platform)::boolean,true) or w is null then 'closed'
       else null end);
end $$;

create function arena_availability_at(p_plan text,p_start timestamptz,p_minutes int default null,
 p_override boolean default false,p_ignore uuid default null) returns jsonb
language plpgsql stable set search_path=public as $$
declare p gaming_packages; b bookings; local_start timestamp:=p_start at time zone 'Asia/Kolkata';
        local_end timestamp; ends timestamptz; mins int; calendar jsonb; span tstzrange; needed int4multirange;
        reason text; clock_minutes int; return_minutes int;
begin
 select * into p from gaming_packages where id=p_plan;
 if p_ignore is not null then
   select * into b from bookings where id=p_ignore;
   -- existing bookings keep their original mode, duration and platform
   if b.id is not null then
     p.booking_mode:=b.booking_mode; p.platform:=b.platform; p.minutes:=b.minutes;
     p.active:=true; p.available_from:=null; p.available_until:=null;
   end if;
 end if;
 if not coalesce(p.active,false) then return jsonb_build_object('state','unavailable','reason','package_unavailable'); end if;
 mins:=coalesce(p_minutes,p.minutes);
 if mins not between 1 and 1440 or (p.booking_mode='rental' and mins<>p.minutes) then
   return jsonb_build_object('state','unavailable','reason','duration');
 end if;
 ends:=p_start+make_interval(mins=>mins);
 local_end:=ends at time zone 'Asia/Kolkata';
 calendar:=arena_schedule_day(local_start::date,p.platform,p.booking_mode);
 reason:=calendar->>'reason';
 if p_override and reason in ('outside_period','closed','advance_limit') then reason:=null; end if;
 clock_minutes:=extract(hour from local_start)::int*60+extract(minute from local_start)::int;
 return_minutes:=extract(hour from local_end)::int*60+extract(minute from local_end)::int;
 if reason is null then
   reason:=case
     when p_start<=now() then 'past'
     when p_start<>date_trunc('minute',p_start) then 'outside_hours'
     when local_start::date<p.available_from or (case when p.booking_mode='rental' then local_start::date
         else ((ends-interval '1 microsecond') at time zone 'Asia/Kolkata')::date end)>p.available_until then 'package_unavailable'
     when not p_override and (clock_minutes<(calendar->>'open')::int or clock_minutes>=(calendar->>'close')::int) then 'outside_hours'
     when not p_override and p.booking_mode='rental' and
          (return_minutes<(calendar->>'returnOpen')::int or return_minutes>=(calendar->>'returnClose')::int) then 'return_hours'
   end;
 end if;
 if reason is null then
   span:=case when p.booking_mode='rental' then tstzrange(p_start,ends,'[)')
     when p_override then tstzrange(p_start,ends+make_interval(mins=>coalesce((arena_schedule('session')->>'buffer')::int,0)),'[)')
     else arena_period(p_start,p.platform,mins) end;
   needed:=arena_resource_set(p.platform,p.booking_mode);
   reason:=case
     when span is null then 'duration'
     when needed @> 1 and arena_console_away(span,p_ignore) then 'rented'
     when exists(select 1 from resource_reservations r where
          (p_ignore is null or r.booking_id is distinct from p_ignore) and r.resources && needed and r.period && span) then
       case when p.booking_mode<>'rental' and exists(
         select 1 from resource_reservations r join bookings rb on rb.id=r.booking_id
         where rb.booking_mode='rental' and r.period && span and r.resources && needed
           and rb.id is distinct from p_ignore
       ) then 'rented' else 'conflict' end
   end;
 end if;
 return calendar||jsonb_build_object('starts_at',p_start,'ends_at',ends,'total',arena_package_price(p),
   'state',case when reason is null then 'available' else 'unavailable' end,'reason',reason,
   'period',case when reason is null then span::text end);
end $$;

create function arena_availability_day(p_plan text,p_day date,p_minutes int default null) returns jsonb
language plpgsql stable set search_path=public as $$
declare p gaming_packages; calendar jsonb; candidates jsonb; available jsonb; reason text;
begin
 select * into p from gaming_packages where id=p_plan and active;
 if not found then return jsonb_build_object('day',p_day,'reason','package_unavailable','slots','[]'::jsonb); end if;
 calendar:=arena_schedule_day(p_day,p.platform,p.booking_mode);
 reason:=calendar->>'reason';
 if reason is null and (p_day<p.available_from or p_day>p.available_until) then reason:='package_unavailable'; end if;
 if reason is null then
   with times as materialized (
     select arena_availability_at(p_plan,(p_day::timestamp+make_interval(mins=>m)) at time zone 'Asia/Kolkata',p_minutes) slot,m
     from (
       select generate_series((calendar->>'open')::int,(calendar->>'close')::int-1,15) m
       union
       select ceil(extract(epoch from ((upper(r.period) at time zone 'Asia/Kolkata')-p_day::timestamp))/60)::int
       from resource_reservations r where r.resources && arena_resource_set(p.platform,p.booking_mode)
         and upper(r.period)>(p_day::timestamp at time zone 'Asia/Kolkata')
         and upper(r.period)<((p_day+1)::timestamp at time zone 'Asia/Kolkata')
       union
       select floor(extract(epoch from ((now() at time zone 'Asia/Kolkata')-p_day::timestamp))/60)::int+1
       where p_day=(now() at time zone 'Asia/Kolkata')::date
     ) candidate
     where m>=(calendar->>'open')::int and m<(calendar->>'close')::int
   )
   select coalesce(jsonb_agg(slot-'period' order by m),'[]'),coalesce(jsonb_agg(slot-'period' order by m) filter(where slot->>'state'='available'),'[]') into candidates,available from times;
   if jsonb_array_length(available)=0 then
     reason:=case
       when exists(select 1 from jsonb_array_elements(candidates) v where v->>'reason'='rented') then 'rented'
       when exists(select 1 from jsonb_array_elements(candidates) v where v->>'reason'='conflict') then 'booked'
       when exists(select 1 from jsonb_array_elements(candidates) v where v->>'reason'='duration') then 'duration'
       when exists(select 1 from jsonb_array_elements(candidates) v where v->>'reason'='return_hours') then 'return_hours'
       when exists(select 1 from jsonb_array_elements(candidates) v where v->>'reason'='package_unavailable') then 'package_unavailable'
       else 'past' end;
   end if;
 end if;
 return calendar||jsonb_build_object('reason',reason,'slots',coalesce(available,'[]'));
end $$;

create function arena_availability_calendar(p_plan text,p_first date,p_last date,p_minutes int default null) returns setof jsonb
language sql stable set search_path=public as $$
 select arena_availability_day(p_plan,p_first+i,p_minutes)-'slots'
 from generate_series(0,least(89,p_last-p_first)) i;
$$;

create function arena_availability_next(p_plan text,p_from date,p_minutes int default null) returns jsonb
language plpgsql stable set search_path=public as $$
declare p gaming_packages; s jsonb; d date; last_day date; quote jsonb;
 today date:=(now() at time zone 'Asia/Kolkata')::date;
begin
 select * into p from gaming_packages where id=p_plan and active;
 if not found then return null; end if;
 s:=arena_schedule(p.booking_mode);
 d:=greatest(today,p_from,(s->>'start')::date,p.available_from);
 last_day:=least((s->>'end')::date,p.available_until,today+(s->>'maxAdvance')::int,d+730);
 if d is null or last_day is null then return null; end if;
 while d<=last_day loop
   quote:=arena_availability_day(p_plan,d,p_minutes);
   if quote->>'reason' is null then return quote; end if;
   d:=d+1;
 end loop;
 return null;
end $$;

create or replace function arena_slot_at(p_start timestamptz,p_plan text) returns jsonb
language sql stable set search_path=public as $$
 with quote as (select arena_availability_at(p_plan,p_start) q)
 select case when q->>'reason' in ('conflict','rented') then
   jsonb_set(q-'period','{state}',to_jsonb(coalesce((
     select case when r.booking_id is null then 'reserved'
       when b.status in ('pending','under review') then 'pending' else 'booked' end
     from resource_reservations r left join bookings b on b.id=r.booking_id
     join gaming_packages p on p.id=p_plan
     where r.resources && arena_resource_set(p.platform,p.booking_mode)
       and r.period && tstzrange(p_start,(q->>'ends_at')::timestamptz,'[)')
     order by r.booking_id nulls first limit 1
   ),'unavailable'))) else q-'period' end from quote;
$$;
create or replace function arena_slots(p_day date,p_plan text)
returns table(starts_at timestamptz,ends_at timestamptz,state text)
language sql stable set search_path=public as $$
 select (q->>'starts_at')::timestamptz,(q->>'ends_at')::timestamptz,q->>'state'
 from jsonb_array_elements(arena_availability_day(p_plan,p_day)->'slots') q;
$$;
create or replace function arena_front_desk_quote(p_plan text,p_start timestamptz,p_minutes int default null) returns jsonb
language sql stable set search_path=public as $$
 select arena_availability_at(p_plan,p_start,p_minutes)-'period';
$$;
create or replace function arena_front_desk_slots(p_plan text,p_day date,p_minutes int default null) returns setof jsonb
language sql stable set search_path=public as $$
 select * from jsonb_array_elements(arena_availability_day(p_plan,p_day,p_minutes)->'slots');
$$;

create or replace function arena_book(p_plan text,p_start timestamptz,p_name text,p_email text,p_instagram text,p_notes text,p_hash text,p_reference text,p_eligible boolean,p_expected int default null) returns bookings language plpgsql set search_path=public as $$
declare p gaming_packages; b bookings; c uuid; price_due int; slot jsonb;
begin
 perform arena_expire_checkout();
 perform 1 from website_settings where id=1 for share;
 select * into p from gaming_packages where id=p_plan and active for share;
 if not found or p_eligible is not true then raise exception 'Invalid plan or eligibility'; end if;
 price_due:=arena_package_price(p);
 if p_expected is not null and p_expected<>price_due then raise exception 'Price changed' using errcode='22023'; end if;
 slot:=arena_availability_at(p_plan,p_start);
 if slot is null or slot->>'state'<>'available' then raise exception 'Slot unavailable' using errcode='23P01', detail=coalesce(slot->>'reason','conflict'); end if;
 insert into customers(email,name) values(lower(p_email),p_name) on conflict(email) do update set name=excluded.name returning id into c;
 insert into bookings(reference,tracking_hash,customer_id,name,email,instagram,plan_id,plan_name,platform,minutes,base_price,discount,total,starts_at,ends_at,notes,booking_mode)
 values(p_reference,p_hash,c,p_name,lower(p_email),p_instagram,p.id,p.name,p.platform,p.minutes,p.price,p.price-price_due,price_due,p_start,(slot->>'ends_at')::timestamptz,p_notes,p.booking_mode) returning * into b;
 insert into resource_reservations(booking_id,period,kind) values(b.id,(slot->>'period')::tstzrange,'booking');
 insert into booking_status_history(booking_id,status) values(b.id,'pending');
 insert into notifications(message) values('New booking '||b.reference);
 return b;
end $$;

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
 if (p->>'automated')::boolean then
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

create or replace function arena_move_booking(p_id uuid,p_start timestamptz,p_actor uuid) returns void language plpgsql set search_path=public as $$
declare b bookings; moved tstzrange;
begin
 select * into strict b from bookings where id=p_id for update;
 if b.rental_collected_at is not null then raise exception 'A collected console cannot be rescheduled'; end if;
 if b.status not in ('pending','under review','confirmed','ready','rescheduled') then raise exception 'Booking cannot be rescheduled'; end if;
 if b.payment_provider='famgateway' and b.payment='unpaid' then raise exception 'Resolve payment first'; end if;
 moved:= (arena_availability_at(b.plan_id,p_start,b.minutes,false,b.id)->>'period')::tstzrange;
 if moved is null or p_start<=now() or p_start<>date_trunc('minute',p_start) then raise exception 'Time unavailable'; end if;
 update resource_reservations set period=moved where booking_id=b.id;
 if not found then raise exception 'Reservation missing'; end if;
 update bookings set schedule_override=false,starts_at=p_start,ends_at=p_start+make_interval(mins=>b.minutes),
   status=case when status in ('pending','under review') then status else 'rescheduled' end
 where id=b.id;
 insert into booking_status_history(booking_id,status) values(b.id,'rescheduled');
 insert into audit_logs(actor,action,target) values(p_actor,'rescheduled',b.reference);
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
     if b.platform='ps5' then
       perform pg_advisory_xact_lock(74824032);
       if arena_console_away(tstzrange(b.starts_at,b.ends_at,'[)'),b.id) then
         raise exception 'Console has not been returned' using errcode='23P01';
       end if;
     end if;
     if not exists(select from resource_reservations where booking_id=b.id) then
       desired:=(arena_availability_at(b.plan_id,b.starts_at,b.minutes,b.schedule_override,b.id)->>'period')::tstzrange;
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

create or replace function arena_ticket_scan(p_code text,p_redeem boolean,p_override text,p_actor uuid,p_override_reason text) returns jsonb
language plpgsql set search_path=public as $$
declare t gaming_tickets; b bookings; desired tstzrange; current_period tstzrange; started timestamptz:=clock_timestamp();
 state text:='valid'; reason text; until timestamptz; restriction text; conflict text; settings jsonb; schedule_window jsonb; local_date date;
begin
 perform pg_advisory_xact_lock(74824031);
 started:=clock_timestamp();
 select * into b from bookings where reference=upper(p_code)
   or id=(select booking_id from gaming_tickets where code=p_code) for update;
 if not found then return jsonb_build_object('state','invalid'); end if;
 select * into t from gaming_tickets where booking_id=b.id for update;
 if b.status in ('cancelled','rejected','no-show') or b.payment='refunded' then state:='cancelled';
 elsif b.payment<>'received' then state:='unpaid';
 elsif t.booking_id is null then state:='invalid';
 elsif t.redeemed_at is not null or b.status in ('started','completed') then state:='redeemed';
 elsif t.expires_at<=started then state:='expired';
 elsif b.booking_mode='rental' then state:='rental_ticket';
 elsif b.status not in ('confirmed','ready','rescheduled','expired') then state:='wrong_time';
 else
   until:=started+make_interval(mins=>b.minutes);
   local_date:=(started at time zone 'Asia/Kolkata')::date;
   select value->'settings' into settings from website_settings where id=1;
   schedule_window:=arena_window(local_date,b.platform);
   desired:=arena_period(started,b.platform,b.minutes);
   if b.platform='ps5' then perform pg_advisory_xact_lock(74824032); end if;
   restriction:=case
     when local_date < (settings->>'start')::date or local_date > (settings->>'end')::date then 'outside_dates'
     when schedule_window is null then 'arena_closed'
     when desired is null then 'outside_hours'
   end;
   reason:=case
     when b.ends_at<=started or b.status='expired' then 'too_late'
     when started<b.starts_at then 'too_early'
     when restriction is not null then 'outside_schedule'
   end;
   if reason is not null and (
     not p_redeem or p_override is distinct from reason or
     coalesce(char_length(trim(p_override_reason)),0) not between 5 and 240 or
     not exists(select from profiles where id=p_actor and role='admin')
   ) then
     return jsonb_build_object('state','outside_window','reason',reason,'reference',b.reference,
       'name',b.name,'plan',b.plan_name,'minutes',b.minutes,'starts_at',b.starts_at,'ends_at',b.ends_at,
       'restriction',restriction,'proposed_start',started,'proposed_end',until);
   end if;
   select period into current_period from resource_reservations where booking_id=b.id for update;
   if desired is null and reason is not null then
     desired:=tstzrange(started,until+make_interval(mins=>coalesce((schedule_window->>'buffer')::int,(settings->>'buffer')::int,0)),'[)');
   end if;
   if current_period is not null and current_period @> tstzrange(started,until,'[)') then desired:=current_period; end if;
   select coalesce(other.reference,r.kind) into conflict
     from resource_reservations r left join bookings other on other.id=r.booking_id
     where r.booking_id is distinct from b.id and r.resources && arena_resource_set(b.platform,b.booking_mode) and r.period && desired limit 1;
   if conflict is null then
     select reference into conflict from bookings where id<>b.id and status='started'
       and (session_end>started or session_paused_at is not null) limit 1;
   end if;
   if b.platform='ps5' and arena_console_away(tstzrange(started,until,'[)'),b.id) then
     conflict:='PS5 rental awaiting return';
   end if;
   if desired is null or (current_period is null and reason is null) or conflict is not null then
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
       insert into audit_logs(actor,action,target) values(p_actor,case when reason is not null then 'override ticket window: '||reason||' · '||trim(p_override_reason)||' · '||b.starts_at||' → '||b.ends_at||' / '||started||' → '||until else 'redeem ticket' end,b.reference);
       state:='activated';
     exception when exclusion_violation then
       state:='resource_unavailable';
     end;
   end if;
 end if;
 return jsonb_build_object('state',state,'reason',reason,'restriction',restriction,'conflict',conflict,'reference',b.reference,'name',b.name,'plan',b.plan_name,'platform',b.platform,
   'minutes',b.minutes,'starts_at',b.starts_at,'ends_at',b.ends_at,'checked_in_at',case when state='activated' then started else t.redeemed_at end,
   'session_end',case when state='activated' then until else b.session_end end);
end $$;

create or replace function arena_ticket_lookup(p_code text,p_redeem boolean,p_early boolean,p_actor uuid) returns jsonb
language plpgsql set search_path=public as $$
declare t gaming_tickets; b bookings; desired tstzrange; current_period tstzrange; started timestamptz:=clock_timestamp();
 state text:='valid'; until timestamptz;
begin
 select * into b from bookings where reference=upper(p_code)
   or id=(select booking_id from gaming_tickets where code=p_code) for update;
 if b.booking_mode='rental' then return jsonb_build_object('state','rental_ticket'); end if;
 if not found then return jsonb_build_object('state','invalid'); end if;
 select * into t from gaming_tickets where booking_id=b.id for update;
 if b.status in ('cancelled','rejected','no-show') or b.payment='refunded' then state:='cancelled';
 elsif b.payment<>'received' then state:='unpaid';
 elsif t.booking_id is null then state:='invalid';
 elsif t.redeemed_at is not null or b.status in ('started','completed') then state:='redeemed';
 elsif t.expires_at<=started or b.ends_at<=started or b.status='expired' then state:='expired';
 elsif b.status not in ('confirmed','ready','rescheduled') or (started<b.starts_at and not p_early) then state:='wrong_time';
 else
   until:=started+make_interval(mins=>b.minutes);
   select period into current_period from resource_reservations where booking_id=b.id for update;
   desired:=arena_period(started,b.platform,b.minutes);
   if current_period is not null and current_period @> tstzrange(started,until,'[)') then desired:=current_period; end if;
   if desired is null or current_period is null or
     exists(select from resource_reservations where (booking_id is distinct from b.id) and resources && arena_resource_set(b.platform,b.booking_mode) and period && desired)
     or exists(select from bookings where id<>b.id and status='started' and (session_end>started or session_paused_at is not null)) then
      state:='resource_unavailable';
   elsif p_redeem then
     begin
       update resource_reservations set period=desired where booking_id=b.id;
       update gaming_tickets set redeemed_at=started,redeemed_by=p_actor where booking_id=b.id;
       update bookings set status='started',session_start=started,session_end=until where id=b.id;
       insert into booking_status_history(booking_id,status) values(b.id,'started');
       insert into audit_logs(actor,action,target) values(p_actor,case when started<b.starts_at then 'redeem ticket early' else 'redeem ticket' end,b.reference);
       state:='activated';
     exception when exclusion_violation then
       state:='resource_unavailable';
     end;
   end if;
 end if;
 return jsonb_build_object('state',state,'reference',b.reference,'name',b.name,'plan',b.plan_name,'platform',b.platform,
   'minutes',b.minutes,'starts_at',b.starts_at,'ends_at',b.ends_at,'session_end',case when state='activated' then until else b.session_end end);
end $$;

create or replace function arena_offer_extension(p_id uuid,p_plan text,p_hash text,p_actor uuid) returns jsonb language plpgsql set search_path=public as $$
declare b bookings; p gaming_packages; e extension_requests;r tstzrange; proposed tstzrange; finish timestamptz; due int; hold uuid;
begin
 perform arena_expire_extensions();
 select * into strict b from bookings where id=p_id for update;
 select * into strict p from gaming_packages where id=p_plan and active and platform=b.platform and booking_mode='session' for share;
 due:=arena_package_price(p);
 if b.status<>'started' or b.payment<>'received' or b.session_paused_at is not null
   or b.session_end<=now()+interval '5 minutes' or due<=0 then raise exception 'Extension unavailable'; end if;
 finish:=b.session_end+make_interval(mins=>p.minutes);
 proposed:=arena_period(b.session_start,b.platform,ceil(extract(epoch from finish-b.session_start)/60)::int);
 select period into strict r from resource_reservations where booking_id=b.id for update;
 if proposed is null then raise exception 'Extension exceeds operating availability'; end if;
 if upper(proposed)>upper(r) then
   insert into resource_reservations(period,kind,resources) values(tstzrange(upper(r),upper(proposed),'[)'),'blocked',arena_resource_set(b.platform,b.booking_mode)) returning id into hold;
 end if;
 insert into extension_requests(booking_id,hold_id,token_hash,minutes,amount,prior_end,new_end)
 values(b.id,hold,p_hash,p.minutes,due,b.session_end,finish) returning * into e;
 insert into audit_logs(actor,action,target) values(p_actor,'extension payment requested',b.reference);
 return jsonb_build_object('id',e.id,'amount',e.amount);
end $$;

revoke execute on function arena_assign_resources(),arena_guard_rental() from public,anon,authenticated;
revoke execute on function arena_resource_set(text,text),arena_console_away(tstzrange,uuid),
 arena_manage_rental(uuid,text,uuid),arena_schedule(text),arena_schedule_day(date,text,text),
 arena_availability_at(text,timestamptz,int,boolean,uuid),arena_availability_day(text,date,int),
 arena_availability_calendar(text,date,date,int),arena_availability_next(text,date,int)
 from public,anon,authenticated;
grant execute on function arena_resource_set(text,text),arena_console_away(tstzrange,uuid),
 arena_manage_rental(uuid,text,uuid),arena_schedule(text),arena_schedule_day(date,text,text),
 arena_availability_at(text,timestamptz,int,boolean,uuid),arena_availability_day(text,date,int),
 arena_availability_calendar(text,date,date,int),arena_availability_next(text,date,int)
 to service_role;
