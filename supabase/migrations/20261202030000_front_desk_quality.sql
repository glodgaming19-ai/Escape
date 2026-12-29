create function arena_front_desk_quote(p_plan text,p_start timestamptz,p_minutes int default null)
returns jsonb language sql stable set search_path=public as $$
 select jsonb_build_object('starts_at',p_start,'ends_at',p_start+make_interval(mins=>m.minutes),
   'total',arena_package_price(p),'state',
   case when p_start<=now() or s.period is null then 'unavailable'
     when exists(select 1 from resource_reservations r where r.period && s.period) then 'occupied'
     else 'available' end)
 from gaming_packages p
 cross join lateral (select coalesce(p_minutes,p.minutes) minutes) m
 cross join lateral (select arena_period(p_start,p.platform,m.minutes) period) s
 where p.id=p_plan and p.active and p_start=date_trunc('minute',p_start)
   and (p.available_from is null or (p_start at time zone 'Asia/Kolkata')::date>=p.available_from)
   and (p.available_until is null or
     ((p_start+make_interval(mins=>m.minutes)-interval '1 microsecond') at time zone 'Asia/Kolkata')::date<=p.available_until);
$$;

create function arena_front_desk_slots(p_plan text,p_day date,p_minutes int default null)
returns setof jsonb language sql stable set search_path=public as $$
 select q.slot from gaming_packages p
 cross join lateral (select arena_window(p_day,p.platform) w) w
 cross join lateral generate_series((w.w->>'open')::int,(w.w->>'close')::int-1,15) m
 cross join lateral (select arena_front_desk_quote(p_plan,
   (p_day::timestamp+make_interval(mins=>m)) at time zone 'Asia/Kolkata',p_minutes) slot) q
 where p.id=p_plan and p.active and q.slot->>'state'='available' order by m;
$$;
revoke all on function arena_front_desk_quote(text,timestamptz,int),arena_front_desk_slots(text,date,int) from public,anon,authenticated;
grant execute on function arena_front_desk_quote(text,timestamptz,int),arena_front_desk_slots(text,date,int) to service_role;

create table arena_operations(
 scope text primary key check(scope in ('manual','scanner','delivery')),
 operation_id uuid not null,
 happened_at timestamptz not null default now(),
 stage text not null check(length(stage)<=48),
 detail text not null check(length(detail)<=100),
 code text check(code ~ '^[A-Z0-9]{3,10}$')
);
alter table arena_operations enable row level security;
revoke all on arena_operations from public,anon,authenticated;
grant select,insert,update on arena_operations to service_role;

-- A complimentary payment waives the full remaining amount. Record the
-- waiver in the discount so the original booking total check stays intact.
create or replace function arena_record_offline_payment(p_id uuid,p_actor uuid,p_method text,p_amount int,p_reference text,p_notes text)
returns void language plpgsql set search_path=public as $$
declare b bookings;
begin
 if not exists(select from profiles where id=p_actor and role='admin') or
    p_method is null or p_method not in ('cash','upi','other','complimentary') or
    (p_reference is not null and (p_method<>'upi' or p_reference !~ '^[0-9]{12}$')) or
    (p_method='complimentary' and coalesce(length(trim(p_notes)),0)<5) or
    length(p_notes)>500 then raise exception 'Invalid payment details'; end if;
 select * into strict b from bookings where id=p_id for update;
 if b.payment <> 'unpaid' or b.status not in ('pending','under review') or
    b.starts_at <= now() or b.checkout_expires_at<=now() or
    not exists(select from resource_reservations where booking_id=b.id) or
    exists(select from gateway_orders where booking_id=b.id and state in ('verified','review')) or
    p_amount is null or (p_method='complimentary' and (p_amount<>0 or b.payment_provider='famgateway')) or
    (p_method<>'complimentary' and (p_amount<=0 or p_amount<>b.total)) then
    raise exception 'Payment or reservation requires staff review';
 end if;
 if p_reference is not null and exists(select from gateway_orders where transaction_ref=p_reference) then
    raise exception 'Transfer reference already used';
 end if;
 if p_amount>0 then
   insert into payments(booking_id,amount,offline_method,staff_note) values (b.id,p_amount,p_method,p_notes);
 end if;
 update bookings set payment='received',status='confirmed',payment_provider='manual',
   offline_method=p_method,upi_state='verified',upi_reference=p_reference,checkout_expires_at=null,
   discount=case when p_method='complimentary' then discount+b.total else discount end,
   total=case when p_method='complimentary' then 0 else total end
   where id=b.id;
 insert into booking_status_history(booking_id,status) values(b.id,'confirmed');
 insert into audit_logs(actor,action,target) values(p_actor,'record '||p_method||' payment · '||coalesce(p_notes,''),b.reference);
end $$;

create or replace function arena_front_desk_book(p jsonb,p_actor uuid)
returns bookings language plpgsql set search_path=public as $$
declare pack gaming_packages; b bookings; c uuid; e text:=lower(nullif(p->>'email',''));
 start_at timestamptz:=(p->>'start')::timestamptz; selected_slot jsonb; mins int;
 due int; discount_value int:=coalesce((p->>'discount')::int,0); extra int:=coalesce((p->>'extra')::int,0);
 delivery_channel text:=nullif(p->>'delivery','in_person'); method text:=p->>'method';
 stage text:='admin authorization'; failure_code text;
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
 selected_slot:=arena_front_desk_quote(pack.id,start_at,mins);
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
  base_price,discount,additional_charges,total,starts_at,ends_at,notes,internal_notes,delivery_preference,whatsapp_phone,payment_required,checkout_expires_at)
 values(p->>'reference',p->>'hash',c,p->>'name',e,p->>'phone',p->>'instagram',pack.id,pack.name,pack.platform,mins,
  pack.price,pack.price-arena_package_price(pack)+discount_value,extra,due,start_at,start_at+make_interval(mins=>mins),
  p->>'notes',p->>'internal',delivery_channel,p->>'whatsapp',method is not distinct from 'famgateway',
  case when method='famgateway' then least(start_at,now()+interval '5 minutes') end) returning * into b;
 stage:='reservation insert';
 insert into resource_reservations(booking_id,period,kind) values(b.id,arena_period(start_at,pack.platform,mins),'booking');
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
 stage:='booking result';
 select * into strict b from bookings where id=b.id;
 return b;
exception when others then
 get stacked diagnostics failure_code=returned_sqlstate;
 raise exception 'Front desk booking failed' using errcode=failure_code, detail=stage;
end $$;

alter table bookings add column delivery_tracking_hash text unique
 check(delivery_tracking_hash is null or delivery_tracking_hash ~ '^[0-9a-f]{64}$');
alter table ticket_deliveries add column first_attempt_at timestamptz, add column provider_http_status int
 check(provider_http_status is null or provider_http_status between 100 and 599);

-- An earlier first send can predate the last recorded attempt. Use the
-- creation time for migrated jobs so a retry never exceeds provider deduplication.
update ticket_deliveries set first_attempt_at=created_at where attempts>0;

create function arena_clear_delivery_link() returns trigger language plpgsql set search_path=public as $$
begin
 if new.tracking_hash is distinct from old.tracking_hash then new.delivery_tracking_hash:=null; end if;
 return new;
end $$;
create trigger arena_revoke_delivery_link before update of tracking_hash on bookings
 for each row execute function arena_clear_delivery_link();
revoke all on function arena_clear_delivery_link() from public,anon,authenticated;

create function arena_add_ticket_delivery(p_id uuid,p_actor uuid,p_channel text,p_recipient text,p_hash text)
returns void language plpgsql set search_path=public as $$
declare b bookings; d ticket_deliveries; selected_channel text:=p_channel;
begin
 if not exists(select 1 from profiles where id=p_actor and role='admin') or
  selected_channel not in ('email','whatsapp') or selected_channel is null or
  p_hash is null or p_hash !~ '^[0-9a-f]{64}$' or p_recipient is null or
  (selected_channel='email' and (length(p_recipient)>254 or p_recipient !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')) or
  (selected_channel='whatsapp' and p_recipient !~ '^\+91[6-9][0-9]{9}$') then raise exception 'Invalid delivery details'; end if;
 select * into strict b from bookings where id=p_id for update;
 if b.payment<>'received' or b.status not in ('confirmed','ready','rescheduled','started') or b.tracking_hash like 'deleted-%'
  or (b.delivery_tracking_hash is not null and b.delivery_tracking_hash<>p_hash)
  or not exists(select 1 from gaming_tickets where booking_id=b.id and redeemed_at is null and expires_at>now()) then
  raise exception 'Booking is ineligible for delivery';
 end if;
 select * into d from ticket_deliveries t where t.booking_id=b.id and t.channel=p_channel for update;
 if found and (d.attempts>0 or d.state<>'pending') then raise exception 'Delivery has already been attempted'; end if;
 update bookings set delivery_tracking_hash=case when tracking_hash=p_hash then null else p_hash end,
  email=case when selected_channel='email' then lower(p_recipient) else email end,
  whatsapp_phone=case when selected_channel='whatsapp' then p_recipient else whatsapp_phone end,
  delivery_preference=case when delivery_preference is null then selected_channel when delivery_preference<>selected_channel then 'both' else selected_channel end
  where id=b.id;
 insert into ticket_deliveries(booking_id,channel) values(b.id,p_channel)
 on conflict on constraint ticket_deliveries_pkey do update set created_at=now(),next_attempt_at=now();
 insert into audit_logs(actor,action,target) values(p_actor,'queue consented '||selected_channel||' ticket delivery',b.reference);
end $$;
revoke all on function arena_add_ticket_delivery(uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function arena_add_ticket_delivery(uuid,uuid,text,text,text) to service_role;

create or replace function arena_claim_ticket_delivery(p_booking uuid,p_email boolean,p_whatsapp boolean)
returns table(booking_id uuid,channel text,claim_id uuid,attempts int,reference text,email text,phone text,tracking_hash text)
language plpgsql set search_path=public as $$
begin
 -- A provider might already have accepted a message before the worker lost
 -- its lease. WhatsApp has no request deduplication key, so offer the fallback.
 update ticket_deliveries d set state='failed',claim_id=null
 where d.channel='whatsapp' and d.state='sending' and d.next_attempt_at<=now()
   and (p_booking is null or d.booking_id=p_booking);
 update ticket_deliveries d set state='failed',claim_id=null,failure_reason='Email retry window closed.'
 where d.channel='email' and d.state in ('pending','sending') and d.first_attempt_at<=now()-interval '23 hours'
   and (p_booking is null or d.booking_id=p_booking);
 return query
 with due as (
   select delivery.booking_id,delivery.channel from ticket_deliveries delivery
   join bookings b on b.id=delivery.booking_id
   join gaming_tickets t on t.booking_id=b.id
   where (p_booking is null or b.id=p_booking)
     and ((delivery.channel='email' and p_email) or (delivery.channel='whatsapp' and p_whatsapp))
     and (delivery.state='pending' or (delivery.state='sending' and delivery.channel='email'))
     and (delivery.first_attempt_at is null or delivery.first_attempt_at>now()-interval '23 hours')
     and delivery.attempts<4 and delivery.next_attempt_at<=now()
     and delivery.created_at>now()-interval '3 days'
     and b.payment='received' and b.status in ('confirmed','ready','rescheduled','started')
     and t.redeemed_at is null and t.expires_at>now()
   order by delivery.next_attempt_at limit 12 for update of delivery skip locked
 ), claimed as (
   update ticket_deliveries d set state='sending', attempts=d.attempts+1,last_attempt_at=now(),
     first_attempt_at=coalesce(d.first_attempt_at,now()),
     claim_id=gen_random_uuid(),next_attempt_at=now()+interval '2 minutes'
   from due where d.booking_id=due.booking_id and d.channel=due.channel returning d.*
 )
 select c.booking_id,c.channel,c.claim_id,c.attempts,b.reference,b.email,coalesce(b.whatsapp_phone,b.phone),b.tracking_hash
 from claimed c join bookings b on b.id=c.booking_id;
end $$;
