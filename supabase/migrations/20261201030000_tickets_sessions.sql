create table gaming_tickets(
 booking_id uuid primary key references bookings on delete cascade,
 invoice_number text not null unique,
 code text not null unique default replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''),
 issued_at timestamptz not null default now(),
 expires_at timestamptz not null,
 redeemed_at timestamptz,
 redeemed_by uuid references profiles on delete set null
);
alter table gaming_tickets enable row level security;
revoke all on gaming_tickets from anon,authenticated;
grant select,insert,update,delete on gaming_tickets to service_role;
alter table bookings add column session_paused_at timestamptz,
 add column session_pause_seconds integer not null default 0;
alter table notifications add column event_key text unique;

create function arena_issue_ticket() returns trigger language plpgsql set search_path=public as $$
declare validity int;
begin
 if new.payment='received' and new.status in ('confirmed','ready','rescheduled') then
   select coalesce((value->'settings'->>'ticketValidityDays')::int,10) into validity from website_settings where id=1;
   insert into gaming_tickets(booking_id,invoice_number,expires_at)
     values(new.id,'INV-'||new.reference,now()+make_interval(days=>validity))
   on conflict(booking_id) do nothing;
 end if;
 return new;
end $$;
create trigger issue_gaming_ticket after insert or update of payment,status on bookings for each row execute function arena_issue_ticket();
insert into gaming_tickets(booking_id,invoice_number,issued_at,expires_at)
 select id,'INV-'||reference,created_at,created_at+interval '10 days'
 from bookings where payment='received' and status in ('confirmed','ready','rescheduled') and ends_at>now()
 on conflict(booking_id) do nothing;

create function arena_ticket_lookup(p_code text,p_redeem boolean,p_early boolean,p_actor uuid) returns jsonb
language plpgsql set search_path=public as $$
declare t gaming_tickets; b bookings; desired tstzrange; current_period tstzrange; started timestamptz:=clock_timestamp();
 state text:='valid'; until timestamptz;
begin
 select * into b from bookings where reference=upper(p_code)
   or id=(select booking_id from gaming_tickets where code=p_code) for update;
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
     exists(select from resource_reservations where (booking_id is distinct from b.id) and period && desired)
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

create function arena_live_action(p_id uuid,p_action text,p_actor uuid,p_minutes int,p_note text) returns void
language plpgsql set search_path=public as $$
declare b bookings; r tstzrange; allowed tstzrange; finish timestamptz;
 stamp timestamptz:=clock_timestamp(); pause_seconds int; covered_minutes int;
begin
 select * into strict b from bookings where id=p_id for update;
 if b.status<>'started' or b.session_start is null or b.session_end is null then raise exception 'No active session'; end if;
 if p_action='interruption' then
   if char_length(trim(p_note))<3 then raise exception 'Add an interruption note'; end if;
 elsif p_action='complete' then
   pause_seconds:=b.session_pause_seconds+coalesce(extract(epoch from (least(stamp,b.session_end)-b.session_paused_at))::int,0);
   finish:=least(stamp,b.session_end);
   update bookings set status='completed',session_end=finish,session_paused_at=null,session_pause_seconds=greatest(0,pause_seconds) where id=b.id;
   update resource_reservations set period=tstzrange(lower(period),greatest(lower(period)+interval '1 second',finish),'[)') where booking_id=b.id;
   insert into booking_status_history(booking_id,status) values(b.id,'completed');
   insert into notifications(message,event_key) values('Session completed: '||b.reference,b.id::text||':completed') on conflict(event_key) do nothing;
 elsif p_action='pause' then
   if b.session_paused_at is not null or b.session_end<=stamp then raise exception 'Session cannot be paused'; end if;
   update bookings set session_paused_at=stamp where id=b.id;
 elsif p_action in ('resume','complimentary') then
   if p_action='resume' then
     if b.session_paused_at is null then raise exception 'Session is not paused'; end if;
     pause_seconds:=greatest(0,extract(epoch from (stamp-b.session_paused_at))::int);
     finish:=b.session_end+make_interval(secs=>pause_seconds);
   else
     if p_minutes is null or p_minutes<1 or p_minutes>120 or b.session_paused_at is not null or b.session_end<=stamp then
       raise exception 'Cannot extend this session';
     end if;
     pause_seconds:=0;
     finish:=b.session_end+make_interval(mins=>p_minutes);
   end if;
   select period into strict r from resource_reservations where booking_id=b.id for update;
   covered_minutes:=ceil(extract(epoch from (finish-b.session_start))/60)::int;
   allowed:=arena_period(b.session_start,b.platform,covered_minutes);
   if finish<=stamp or (not (r @> tstzrange(b.session_start,finish,'[)')) and allowed is null) then raise exception 'Session exceeds operating availability'; end if;
   update resource_reservations set period=tstzrange(lower(r),greatest(upper(r),finish,
     finish+coalesce(upper(allowed)-b.session_start-make_interval(mins=>covered_minutes),interval '0')),'[)') where booking_id=b.id;
   update bookings set session_end=finish,session_paused_at=null,session_pause_seconds=session_pause_seconds+pause_seconds,
     minutes=minutes+case when p_action='complimentary' then p_minutes else 0 end where id=b.id;
 else raise exception 'Unknown session action'; end if;
 insert into audit_logs(actor,action,target) values(p_actor,p_action||case when p_action='interruption' then ': '||left(p_note,180) else '' end,b.reference);
end $$;

create function arena_session_tick() returns void language plpgsql set search_path=public as $$
begin
 perform arena_expire_checkout();
 insert into notifications(message,event_key)
 select 'Session ends in '||threshold||' min: '||b.reference,b.id::text||':'||b.session_end||':'||threshold
 from bookings b cross join unnest(array[15,5,1]) threshold
 where b.status='started' and b.session_paused_at is null and b.session_end>now()
   and b.session_end<=now()+make_interval(mins=>threshold)
 on conflict(event_key) do nothing;
 with completed as (
   update bookings set status='completed' where status='started' and session_paused_at is null and session_end<=now()
   returning id,reference
 ), history as (
   insert into booking_status_history(booking_id,status) select id,'completed' from completed
 ), logged as (
   insert into audit_logs(action,target) select 'session completed automatically',reference from completed
 )
 insert into notifications(message,event_key)
 select 'Session completed: '||reference,id::text||':completed' from completed on conflict(event_key) do nothing;
end $$;

revoke execute on function arena_issue_ticket(),arena_ticket_lookup(text,boolean,boolean,uuid),arena_live_action(uuid,text,uuid,int,text),arena_session_tick() from public,anon,authenticated;
grant execute on function arena_ticket_lookup(text,boolean,boolean,uuid),arena_live_action(uuid,text,uuid,int,text),arena_session_tick() to service_role;

create or replace function arena_enter_after_play(p_hash text) returns void language plpgsql set search_path=public as $$
declare campaign jsonb; b bookings;
begin
  select value->'giveaway' into campaign from website_settings where id=1 for share;
  if not coalesce((campaign->>'enabled')::boolean,false)
    or not coalesce((campaign->>'permissions')::boolean,false)
    or nullif(campaign->>'rules','') is null
    or not coalesce(now() >= (campaign->>'opens')::timestamptz and now() < (campaign->>'closes')::timestamptz,false) then
      raise exception 'Giveaway entry closed' using errcode='22023';
  end if;
  select * into b from bookings where tracking_hash=p_hash for share;
  if not found or b.status<>'completed' or b.session_start is null or b.session_end is null
    or b.session_end-b.session_start-make_interval(secs=>b.session_pause_seconds)<interval '30 minutes' or b.minutes<30 then
      raise exception 'At least 30 completed minutes required' using errcode='42501';
  end if;
  insert into giveaway_entries(name,email,booking_id,status) values(b.name,b.email,b.id,'verified');
  insert into notifications(message) values('New eligible giveaway entry for '||b.reference);
end $$;
