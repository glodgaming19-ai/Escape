alter table gaming_packages drop constraint gaming_packages_minutes_check,
  add constraint gaming_packages_minutes_check check(minutes between 15 and 1440 and minutes%15=0),
  add column promo_price int check(promo_price is null or promo_price>=0),
  add column promo_until timestamptz,
  add column available_from date,
  add column available_until date,
  add check (available_until is null or available_from is null or available_until>=available_from);

-- Change only the two known seeded prices. Bookings snapshot the accepted amount.
update gaming_packages set price=4900 where id='quick' and price=5000 and discount=0 and promo_price is null;
update gaming_packages set price=8900 where id='mini' and price=9000 and discount=0 and promo_price is null;
insert into gaming_packages(id,platform,name,minutes,price,active,featured,description,image) values
 ('ps5-2h','ps5','Two-hour Escape',120,32000,true,'recommended',null,null),
 ('ps5-4h','ps5','Four-hour Run',240,62000,true,null,null,null),
 ('ps5-6h','ps5','Six-hour Marathon',360,89900,true,null,null,null),
 ('ps5-8h','ps5','Eight-hour Marathon',480,114900,true,null,null,null),
 ('ps5-10h','ps5','Ten-hour Marathon',600,139900,true,null,null,null),
 ('ps5-12h','ps5','Twelve-hour Marathon',720,159900,true,null,null,null),
 ('ps5-24h','ps5','24-Hour PS5 + GTA VI Experience',1440,199900,true,'best value',
  'One shared display. Overnight access is available on approved dates only. Select a start time and return the equipment at the agreed end time. Café terms apply.',
  '/ps5-24h.webp')
on conflict(id) do nothing;

create function arena_package_price(p gaming_packages) returns int language sql stable set search_path=public as $$
 select case when p.promo_price is not null and p.promo_until>now() then least(p.promo_price,p.price-p.discount) else p.price-p.discount end;
$$;

-- A normal booking fits inside the opening hours of its first date. Crossing
-- midnight additionally requires explicit overnight permission and both dates open.
create function arena_period(p_start timestamptz,p_platform text,p_minutes int) returns tstzrange
language plpgsql stable set search_path=public as $$
declare local_start timestamp:=p_start at time zone 'Asia/Kolkata'; local_end timestamp;
 w jsonb; next_window jsonb; s jsonb; ends timestamptz;
begin
 ends:=p_start+make_interval(mins=>p_minutes);
 local_end:=ends at time zone 'Asia/Kolkata';
 w:=arena_window(local_start::date,p_platform);
 if w is null or p_minutes<1 or p_minutes>1440
   or local_start < local_start::date + make_interval(mins=>(w->>'open')::int)
   or local_start >= local_start::date + make_interval(mins=>(w->>'close')::int) then return null; end if;
 if p_minutes=1440 or local_end > local_start::date + make_interval(mins=>(w->>'close')::int) then
   select value->'settings' into s from website_settings where id=1;
   if local_end::date<>local_start::date+1 or not coalesce((s->>'overnight')::boolean,false) then return null; end if;
   next_window:=arena_window(local_end::date,p_platform);
   if next_window is null or local_end > local_end::date + make_interval(mins=>(next_window->>'close')::int) then return null; end if;
 end if;
 return tstzrange(p_start,ends+make_interval(mins=>(w->>'buffer')::int),'[)');
end $$;

create function arena_slot_at(p_start timestamptz,p_plan text) returns jsonb language sql stable set search_path=public as $$
 select jsonb_build_object('starts_at',p_start,'ends_at',p_start+make_interval(mins=>p.minutes),'state',
   case when p_start<=now() or s.period is null then 'unavailable'
   when exists(select from resource_reservations r where r.booking_id is null and r.period && s.period) then 'reserved'
   when exists(select from resource_reservations r join bookings b on b.id=r.booking_id where r.period && s.period and b.status not in ('pending','under review')) then 'booked'
   when exists(select from resource_reservations r where r.period && s.period) then 'pending'
   else 'available' end)
 from gaming_packages p
 cross join lateral (select arena_period(p_start,p.platform,p.minutes) period) s
 where p.id=p_plan and p.active and p_start=date_trunc('minute',p_start)
   and (p.available_from is null or (p_start at time zone 'Asia/Kolkata')::date >= p.available_from)
   and (p.available_until is null or ((p_start+make_interval(mins=>p.minutes)-interval '1 microsecond') at time zone 'Asia/Kolkata')::date <= p.available_until);
$$;

create or replace function arena_slots(p_day date,p_plan text) returns table(starts_at timestamptz,ends_at timestamptz,state text) language sql stable set search_path=public as $$
 with plan as (select arena_window(p_day,platform) w from gaming_packages where id=p_plan and active),
 candidates as (
   select arena_slot_at((p_day::timestamp+make_interval(mins=>m)) at time zone 'Asia/Kolkata',p_plan) slot
   from plan cross join lateral generate_series((w->>'open')::int,(w->>'close')::int-1,15) m
 )
 select (slot->>'starts_at')::timestamptz,(slot->>'ends_at')::timestamptz,slot->>'state'
 from candidates where slot is not null and slot->>'state'<>'unavailable' order by 1;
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
 slot:=arena_slot_at(p_start,p_plan);
 if slot is null or slot->>'state'<>'available' then raise exception 'Slot unavailable' using errcode='23P01'; end if;
 insert into customers(email,name) values(lower(p_email),p_name) on conflict(email) do update set name=excluded.name returning id into c;
 insert into bookings(reference,tracking_hash,customer_id,name,email,instagram,plan_id,plan_name,platform,minutes,base_price,discount,total,starts_at,ends_at,notes)
 values(p_reference,p_hash,c,p_name,lower(p_email),p_instagram,p.id,p.name,p.platform,p.minutes,p.price,p.price-price_due,price_due,p_start,(slot->>'ends_at')::timestamptz,p_notes) returning * into b;
 insert into resource_reservations(booking_id,period,kind) values(b.id,arena_period(p_start,p.platform,p.minutes),'booking');
 insert into booking_status_history(booking_id,status) values(b.id,'pending');
 insert into notifications(message) values('New booking '||b.reference);
 return b;
end $$;

create function arena_payment_hold() returns interval language sql stable set search_path=public as $$
 select make_interval(mins=>coalesce((value->'settings'->>'paymentHoldMinutes')::int,15)) from website_settings where id=1;
$$;

create or replace function arena_book_checkout(p_plan text,p_start timestamptz,p_name text,p_email text,p_phone text,p_instagram text,p_notes text,p_hash text,p_reference text,p_eligible boolean,p_expected int,p_payment_required boolean) returns bookings language plpgsql set search_path=public as $$
declare b bookings;
begin
 if p_phone is null then raise exception 'Phone required'; end if;
 b:=arena_book(p_plan,p_start,p_name,p_email,p_instagram,p_notes,p_hash,p_reference,p_eligible,p_expected);
 update bookings set phone=p_phone,payment_required=p_payment_required and b.total>0,
  checkout_expires_at=case when p_payment_required and b.total>0 then least(now()+arena_payment_hold(),b.starts_at) end
 where id=b.id returning * into b;
 return b;
end $$;

revoke execute on function arena_package_price(gaming_packages),arena_period(timestamptz,text,int),arena_slot_at(timestamptz,text),arena_payment_hold() from public,anon,authenticated;
grant execute on function arena_package_price(gaming_packages),arena_period(timestamptz,text,int),arena_slot_at(timestamptz,text),arena_payment_hold() to service_role;
