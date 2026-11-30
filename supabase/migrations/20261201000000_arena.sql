create extension if not exists btree_gist;
create extension if not exists pgcrypto;
create table profiles(id uuid primary key references auth.users on delete cascade, role text not null check(role='admin'));
create table website_settings(id int primary key check(id=1),value jsonb not null default '{}');
insert into website_settings values(1,'{}');
create table gaming_packages(id text primary key, platform text not null check(platform in ('ps5','pc')),name text not null,minutes int not null check(minutes between 15 and 720 and minutes%15=0),price int not null check(price>=0),active boolean not null default true,discount int not null default 0 check(discount between 0 and price),description text,image text,featured text check(featured in ('recommended','best value')));
insert into gaming_packages(id,platform,name,minutes,price,active) values ('quick','ps5','Quick Play',15,5000,true),('mini','ps5','Mini Session',30,9000,true),('standard','ps5','Standard Play',60,17000,true),('marathon','ps5','Gaming Marathon',180,47000,true),('ultimate','ps5','Ultimate Gaming',300,77000,true),('minecraft','pc','Minecraft',60,5000,true);
update gaming_packages set featured='recommended' where id='marathon';
update gaming_packages set featured='best value' where id='ultimate';
create table customers(id uuid primary key default gen_random_uuid(),email text unique not null,name text not null,notes text);
create table bookings(
 id uuid primary key default gen_random_uuid(), reference text unique not null, tracking_hash text unique not null,
 customer_id uuid references customers on delete set null, name text not null,email text not null,instagram text,
 plan_id text references gaming_packages,plan_name text not null,platform text not null,minutes int not null,base_price int not null,discount int not null,additional_charges int not null default 0,total int not null check(total=base_price-discount+additional_charges and total>=0),
 starts_at timestamptz not null, ends_at timestamptz not null check(ends_at>starts_at), status text not null default 'pending' check(status in ('pending','under review','confirmed','ready','started','completed','cancelled','rejected','expired','rescheduled','no-show')),
 payment text not null default 'unpaid' check(payment in ('unpaid','received','refunded')), notes text,internal_notes text,eligibility_confirmed boolean not null default true,terms_accepted_at timestamptz not null default now(),created_at timestamptz not null default now(),session_start timestamptz, session_end timestamptz
);
create table resource_reservations(
 id uuid primary key default gen_random_uuid(),resource int not null default 1 check(resource=1),
 booking_id uuid unique references bookings on delete cascade,period tstzrange not null check(not isempty(period)),kind text not null check(kind in ('booking','maintenance','giveaway','blocked')),
 exclude using gist (resource with =,period with &&)
);
create table booking_status_history(id bigint generated always as identity primary key,booking_id uuid not null references bookings on delete cascade,status text not null,created_at timestamptz default now());
create table inbox(id bigint generated always as identity primary key,kind text not null,name text,email text,message text not null,booking_id uuid references bookings on delete cascade,status text not null default 'new',quotation int check(quotation>=0),response text,created_at timestamptz default now());
create table expenses(id bigint generated always as identity primary key,label text not null,category text not null,amount int not null check(amount>=0),date date not null,actual boolean not null default true);
create table payments(id bigint generated always as identity primary key,booking_id uuid not null references bookings,amount int not null check(amount<>0),created_at timestamptz default now());
create table notifications(id bigint generated always as identity primary key,message text not null,read boolean default false,created_at timestamptz default now());
create table audit_logs(id bigint generated always as identity primary key,actor uuid references profiles,action text not null,target text,created_at timestamptz default now());
create table giveaway_entries(id uuid primary key default gen_random_uuid(),name text not null,email text unique not null,status text not null default 'pending' check(status in ('pending','verified','disqualified')),reason text,created_at timestamptz default now());
create table giveaway_draws(id uuid primary key default gen_random_uuid(),entry_id uuid not null references giveaway_entries,confirmed boolean default false,announced boolean default false,created_at timestamptz default now());
create table rate_limits(key text primary key,count int not null,until timestamptz not null);
do $$ declare t text; begin
 foreach t in array array['profiles','website_settings','gaming_packages','customers','bookings','resource_reservations','booking_status_history','inbox','expenses','payments','notifications','audit_logs','giveaway_entries','giveaway_draws','rate_limits'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from anon, authenticated',t);
  execute format('grant select,insert,update,delete on public.%I to service_role',t);
 end loop;
end $$;
grant usage,select on all sequences in schema public to service_role;
create index bookings_date_idx on bookings(starts_at);
create index bookings_customer_idx on bookings(customer_id);
create index history_booking_idx on booking_status_history(booking_id,id);
create function consume_limit(p_key text,p_max int) returns boolean language sql set search_path=public as $$
 insert into rate_limits values(p_key,1,now()+interval '10 minutes')
 on conflict(key) do update set count=case when rate_limits.until<=now() then 1 else rate_limits.count+1 end,until=case when rate_limits.until<=now() then now()+interval '10 minutes' else rate_limits.until end
 returning count<=p_max
$$;
create function arena_window(p_day date,p_platform text) returns jsonb language plpgsql stable set search_path=public as $$
declare s jsonb;
begin
 select coalesce(value->'settings','{}') into s from website_settings where id=1;
 if coalesce((s->>'paused')::boolean,false) or coalesce((s->>'maintenance')::boolean,false) or not coalesce((s->>p_platform)::boolean,true)
 or p_day < coalesce((s->>'start')::date,'2026-12-21') or p_day > coalesce((s->>'end')::date,'2026-12-27')
 or p_day > (now() at time zone 'Asia/Kolkata')::date + (s->>'maxAdvance')::int
 or coalesce(s->'closed','[]') ? p_day::text then return null; end if;
 return jsonb_build_object('open',coalesce((s->'overrides'->p_day::text->>'open')::int,(s->>'open')::int,600),
 'close',coalesce((s->'overrides'->p_day::text->>'close')::int,(s->>'close')::int,1320),'buffer',coalesce((s->>'buffer')::int,0));
end $$;
create function arena_slots(p_day date,p_plan text) returns table(starts_at timestamptz,ends_at timestamptz,state text) language sql stable set search_path=public as $$
 with setup as (select minutes,arena_window(p_day,platform) w from gaming_packages where id=p_plan and active),
 slots as (select (p_day::timestamp + m*interval '1 minute') at time zone 'Asia/Kolkata' a, minutes,(w->>'buffer')::int buffer
 from setup cross join lateral generate_series((w->>'open')::int,(w->>'close')::int-minutes,15) m)
 select a,a+minutes*interval '1 minute',
 case when a<=now() then 'unavailable'
 when exists(select from resource_reservations r where r.booking_id is null and r.period && tstzrange(a,a+(minutes+buffer)*interval '1 minute','[)')) then 'reserved'
 when exists(select from resource_reservations r join bookings b on b.id=r.booking_id where r.period && tstzrange(a,a+(minutes+buffer)*interval '1 minute','[)') and b.status not in ('pending','under review')) then 'booked'
 when exists(select from resource_reservations r where r.period && tstzrange(a,a+(minutes+buffer)*interval '1 minute','[)')) then 'pending'
 else 'available' end from slots order by a
$$;
create function arena_book(p_plan text,p_start timestamptz,p_name text,p_email text,p_instagram text,p_notes text,p_hash text,p_reference text,p_eligible boolean,p_expected int default null) returns bookings language plpgsql set search_path=public as $$
declare p gaming_packages; b bookings; c uuid; w jsonb; e timestamptz;
begin
 perform 1 from website_settings where id=1 for share;
 select * into p from gaming_packages where id=p_plan and active for share;
 if not found or p_eligible is not true then raise exception 'Invalid plan or eligibility'; end if;
 if p_expected is not null and p_expected<>p.price-p.discount then raise exception 'Price changed' using errcode='22023'; end if;
 w:=arena_window((p_start at time zone 'Asia/Kolkata')::date,p.platform);
 select ends_at into e from arena_slots((p_start at time zone 'Asia/Kolkata')::date,p_plan) where starts_at=p_start and state='available';
 if w is null or e is null then raise exception 'Slot unavailable' using errcode='23P01'; end if;
 insert into customers(email,name) values(lower(p_email),p_name) on conflict(email) do update set name=excluded.name returning id into c;
 insert into bookings(reference,tracking_hash,customer_id,name,email,instagram,plan_id,plan_name,platform,minutes,base_price,discount,total,starts_at,ends_at,notes)
 values(p_reference,p_hash,c,p_name,lower(p_email),p_instagram,p.id,p.name,p.platform,p.minutes,p.price,p.discount,p.price-p.discount,p_start,e,p_notes) returning * into b;
 insert into resource_reservations(booking_id,period,kind) values(b.id,tstzrange(p_start,e+(w->>'buffer')::int*interval '1 minute','[)'),'booking');
 insert into booking_status_history(booking_id,status) values(b.id,'pending');
 insert into notifications(message) values('New booking '||b.reference);
 return b;
end $$;
create function arena_admin_booking(p_id uuid,p_action text,p_actor uuid,p_start timestamptz default null) returns void language plpgsql set search_path=public as $$
declare b bookings; w jsonb; e timestamptz; d timestamp; m int;
begin
 perform 1 from website_settings where id=1 for share;
 select * into strict b from bookings where id=p_id for update;
 if p_action='received' then
  if b.payment<>'unpaid' or b.status in ('cancelled','rejected','expired') then raise exception 'Invalid payment state'; end if;
  if b.total>0 then insert into payments(booking_id,amount) values(b.id,b.total); end if;
  update bookings set payment='received' where id=b.id;
  insert into notifications(message) values('Payment recorded for '||b.reference);
 elsif p_action='refunded' then
  if b.payment<>'received' then raise exception 'Invalid payment state'; end if;
  if b.total>0 then insert into payments(booking_id,amount) values(b.id,-b.total); end if;
  update bookings set payment='refunded' where id=b.id;
 else
  if p_action='rescheduled' then
   if b.status not in ('pending','under review','confirmed','ready','rescheduled') then raise exception 'Invalid reschedule'; end if;
   d:=p_start at time zone 'Asia/Kolkata';
   m:=extract(hour from d)::int*60+extract(minute from d)::int;
   w:=arena_window(d::date,b.platform);
   e:=p_start+b.minutes*interval '1 minute';
   if w is null or p_start<=now() or extract(second from d)<>0 or m<(w->>'open')::int or (m-(w->>'open')::int)%15<>0 or m+b.minutes>(w->>'close')::int then raise exception 'Invalid time'; end if;
   update resource_reservations set period=tstzrange(p_start,e+(w->>'buffer')::int*interval '1 minute','[)') where booking_id=b.id;
   update bookings set starts_at=p_start,ends_at=e where id=b.id;
  elsif p_action in ('cancelled','rejected','expired','no-show') and b.status in ('pending','under review','confirmed','ready','rescheduled') then
   delete from resource_reservations where booking_id=b.id;
  elsif p_action='started' and b.status in ('confirmed','ready','rescheduled') then
   if now()<b.starts_at or now()>=b.ends_at or exists(select 1 from bookings where status='started' and session_end>now()) then raise exception 'Session cannot start outside its reservation or while another session is active'; end if;
   update bookings set session_start=now(),session_end=b.ends_at where id=b.id;
  elsif p_action='completed' and b.status='started' then
   update bookings set session_end=now() where id=b.id;
  elsif not ((p_action in ('confirmed','under review') and b.status in ('pending','under review','rescheduled')) or (p_action='ready' and b.status='confirmed')) then
   raise exception 'Invalid status transition';
  end if;
  update bookings set status=case when p_action='rescheduled' and b.status in ('pending','under review') then b.status else p_action end where id=b.id;
  insert into booking_status_history(booking_id,status) values(b.id,p_action);
 end if;
 if p_action='expired' then insert into notifications(message) values('Booking request expired: '||b.reference); end if;
 insert into audit_logs(actor,action,target) values(p_actor,p_action,b.reference);
end $$;
revoke execute on function consume_limit(text,int),arena_window(date,text),arena_slots(date,text),arena_book(text,timestamptz,text,text,text,text,text,text,boolean,int),arena_admin_booking(uuid,text,uuid,timestamptz) from public,anon,authenticated;
grant execute on function consume_limit(text,int),arena_window(date,text),arena_slots(date,text),arena_book(text,timestamptz,text,text,text,text,text,text,boolean,int),arena_admin_booking(uuid,text,uuid,timestamptz) to service_role;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('arena-banners','arena-banners',true,5242880,array['image/jpeg','image/png','image/webp','image/avif']) on conflict do nothing;
create function arena_draw(p_actor uuid) returns void language plpgsql set search_path=public as $$
declare campaign jsonb; winner uuid;
begin
 select value->'giveaway' into campaign from website_settings where id=1 for update;
 if not coalesce((campaign->>'permissions')::boolean,false) or campaign->>'rules' is null or now()<(campaign->>'closes')::timestamptz then raise exception 'Draw unavailable'; end if;
 if exists(select from giveaway_draws) then raise exception 'Winner already drawn'; end if;
 select id into winner from giveaway_entries where status='verified' order by gen_random_uuid() limit 1 for update;
 if winner is null then raise exception 'No eligible entries'; end if;
 insert into giveaway_draws(entry_id) values(winner);
 insert into audit_logs(actor,action,target) values(p_actor,'draw',winner::text);
end $$;
revoke execute on function arena_draw(uuid) from public,anon,authenticated;
grant execute on function arena_draw(uuid) to service_role;

create function arena_delete_customer(p_id uuid,p_actor uuid) returns void language plpgsql set search_path=public as $$
declare c customers;
begin
 select * into strict c from customers where id=p_id for update;
 if exists(select from bookings where customer_id=p_id and status in ('pending','under review','confirmed','ready','started','rescheduled')) then raise exception 'Resolve open bookings before deleting customer data'; end if;
 delete from inbox where email=c.email or booking_id in (select id from bookings where customer_id=p_id);
 update bookings set name='Deleted customer',email='',instagram=null,notes=null,internal_notes=null,tracking_hash='deleted-'||id::text where customer_id=p_id;
 delete from customers where id=p_id;
 insert into audit_logs(actor,action,target) values(p_actor,'anonymize customer',p_id::text);
end $$;
revoke execute on function arena_delete_customer(uuid,uuid) from public,anon,authenticated;
grant execute on function arena_delete_customer(uuid,uuid) to service_role;
create function arena_extend(p_id uuid,p_minutes int,p_charge int,p_actor uuid) returns void language plpgsql set search_path=public as $$
declare b bookings; w jsonb; local_end timestamp; new_end timestamptz;
begin
 if p_minutes<15 or p_minutes>720 or p_minutes%15<>0 or p_charge<0 then raise exception 'Invalid extension'; end if;
 perform 1 from website_settings where id=1 for share;
 select * into strict b from bookings where id=p_id for update;
 if b.status<>'started' or b.session_end<=now() then raise exception 'Session is not active'; end if;
 if b.payment<>'unpaid' and p_charge>0 then raise exception 'Paid booking cannot have a new charge'; end if;
 w:=arena_window((b.starts_at at time zone 'Asia/Kolkata')::date,b.platform);
 new_end:=b.ends_at+p_minutes*interval '1 minute';
 local_end:=new_end at time zone 'Asia/Kolkata';
 if w is null or local_end > ((b.starts_at at time zone 'Asia/Kolkata')::date + (w->>'close')::int*interval '1 minute') then raise exception 'Extension exceeds operating hours'; end if;
 update resource_reservations set period=tstzrange(lower(period),new_end+(w->>'buffer')::int*interval '1 minute','[)') where booking_id=b.id;
 update bookings set ends_at=new_end,session_end=new_end,minutes=b.minutes+p_minutes,additional_charges=b.additional_charges+p_charge,total=b.total+p_charge where id=b.id;
 insert into booking_status_history(booking_id,status) values(b.id,'session extended');
 insert into audit_logs(actor,action,target) values(p_actor,'extend session',b.reference);
end $$;
revoke execute on function arena_extend(uuid,int,int,uuid) from public,anon,authenticated;
grant execute on function arena_extend(uuid,int,int,uuid) to service_role;
create function arena_enter(p_name text,p_email text) returns void language plpgsql set search_path=public as $$
declare campaign jsonb;
begin
 select value->'giveaway' into campaign from website_settings where id=1 for share;
 if not coalesce((campaign->>'enabled')::boolean,false) or not coalesce((campaign->>'permissions')::boolean,false)
 or campaign->>'rules' is null or (campaign->>'opens')::timestamptz>clock_timestamp()
 or (campaign->>'closes')::timestamptz<=clock_timestamp() then raise exception 'Registration closed' using errcode='22023'; end if;
 insert into giveaway_entries(name,email) values(p_name,lower(p_email));
 insert into notifications(message) values('New giveaway entry');
end $$;
revoke execute on function arena_enter(text,text) from public,anon,authenticated;
grant execute on function arena_enter(text,text) to service_role;
create function arena_confirm_draw(p_id uuid,p_start timestamptz,p_end timestamptz,p_actor uuid) returns void language plpgsql set search_path=public as $$
declare winner giveaway_draws; entry_status text;
begin
 select * into strict winner from giveaway_draws where id=p_id for update;
 select status into entry_status from giveaway_entries where id=winner.entry_id for share;
 if winner.confirmed or entry_status<>'verified' or p_start<=now() or p_end<=p_start or p_end-p_start>interval '24 hours' then raise exception 'Invalid draw confirmation'; end if;
 insert into resource_reservations(period,kind) values(tstzrange(p_start,p_end,'[)'),'giveaway');
 update giveaway_draws set confirmed=true where id=p_id;
 insert into audit_logs(actor,action,target) values(p_actor,'confirm giveaway winner',p_id::text);
end $$;
revoke execute on function arena_confirm_draw(uuid,timestamptz,timestamptz,uuid) from public,anon,authenticated;
grant execute on function arena_confirm_draw(uuid,timestamptz,timestamptz,uuid) to service_role;
create function arena_days(p_first date,p_last date,p_plan text) returns table(day text,available boolean) language sql stable set search_path=public as $$
 select (p_first+i)::text, exists(select from arena_slots(p_first+i,p_plan) where state='available')
 from generate_series(0,least(89,p_last-p_first)) as i order by i
$$;
revoke execute on function arena_days(date,date,text) from public,anon,authenticated;
grant execute on function arena_days(date,date,text) to service_role;
