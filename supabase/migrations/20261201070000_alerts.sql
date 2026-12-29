create table push_subscriptions(
 id text primary key,
 owner_id uuid not null references profiles on delete cascade,
 payload jsonb not null,
 created_at timestamptz not null default now()
);
create table push_deliveries(
 id bigint generated always as identity primary key,
 subscription_id text not null references push_subscriptions on delete cascade,
 notification_id bigint not null references notifications on delete cascade,
 attempts int not null default 0,
 leased_until timestamptz,
 delivered_at timestamptz,
 unique(subscription_id,notification_id)
);
alter table push_subscriptions enable row level security;
alter table push_deliveries enable row level security;
revoke all on push_subscriptions,push_deliveries from anon,authenticated;
grant select,insert,update,delete on push_subscriptions,push_deliveries to service_role;
grant usage,select on sequence push_deliveries_id_seq to service_role;

create function arena_claim_alerts() returns jsonb language plpgsql set search_path=public as $$
declare claimed jsonb;
begin
 insert into push_deliveries(subscription_id,notification_id)
 select s.id,n.id from push_subscriptions s join notifications n on n.created_at>=s.created_at
 where n.event_key is not null and n.created_at>=now()-interval '10 minutes'
 on conflict(subscription_id,notification_id) do nothing;
 with candidates as (
   select d.id from push_deliveries d join notifications n on n.id=d.notification_id
   where d.delivered_at is null and (d.leased_until is null or d.leased_until<=now()) and d.attempts<3
   and n.created_at>=now()-interval '10 minutes'
   order by d.id limit 50 for update of d skip locked
 ), sent as (
   update push_deliveries d set leased_until=now()+interval '90 seconds',attempts=d.attempts+1
   where id in (select id from candidates) returning d.*
 )
 select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'notification',n.id,'message',n.message,'subscription',s.payload,'subscriptionId',s.id)),'[]')
 into claimed from sent d join push_subscriptions s on s.id=d.subscription_id join notifications n on n.id=d.notification_id;
 return claimed;
end $$;
revoke execute on function arena_claim_alerts() from public,anon,authenticated;
grant execute on function arena_claim_alerts() to service_role;

create function arena_move_booking(p_id uuid,p_start timestamptz,p_actor uuid) returns void language plpgsql set search_path=public as $$
declare b bookings; moved tstzrange;
begin
 select * into strict b from bookings where id=p_id for update;
 if b.status not in ('pending','under review','confirmed','ready','rescheduled') then raise exception 'Booking cannot be rescheduled'; end if;
 if b.payment_provider='famgateway' and b.payment='unpaid' then raise exception 'Resolve payment first'; end if;
 moved:=arena_period(p_start,b.platform,b.minutes);
 if moved is null or p_start<=now() or p_start<>date_trunc('minute',p_start) then raise exception 'Time unavailable'; end if;
 update resource_reservations set period=moved where booking_id=b.id;
 if not found then raise exception 'Reservation missing'; end if;
 update bookings set starts_at=p_start,ends_at=p_start+make_interval(mins=>b.minutes),
   status=case when status in ('pending','under review') then status else 'rescheduled' end
 where id=b.id;
 insert into booking_status_history(booking_id,status) values(b.id,'rescheduled');
 insert into audit_logs(actor,action,target) values(p_actor,'rescheduled',b.reference);
end $$;

create function arena_reissue_ticket(p_id uuid,p_actor uuid) returns void language plpgsql set search_path=public as $$
declare b bookings; validity int;
begin
 select * into strict b from bookings where id=p_id for update;
 if b.payment<>'received' or b.status not in ('confirmed','ready','rescheduled') or b.ends_at<=now() then raise exception 'Booking is not valid'; end if;
 select coalesce((value->'settings'->>'ticketValidityDays')::int,10) into validity from website_settings where id=1;
 update gaming_tickets set code=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''),
   issued_at=now(),expires_at=now()+make_interval(days=>validity)
 where booking_id=b.id and redeemed_at is null and expires_at<=now();
 if not found then raise exception 'Only an unredeemed expired ticket can be reissued'; end if;
 insert into audit_logs(actor,action,target) values(p_actor,'reissued expired ticket',b.reference);
end $$;
revoke execute on function arena_move_booking(uuid,timestamptz,uuid),arena_reissue_ticket(uuid,uuid) from public,anon,authenticated;
grant execute on function arena_move_booking(uuid,timestamptz,uuid),arena_reissue_ticket(uuid,uuid) to service_role;

create function arena_paid_session_guard() returns trigger language plpgsql set search_path = public as $$
begin
 if new.status='started' and old.status<>'started' and new.payment='received' and
   not exists(select 1 from gaming_tickets where booking_id=new.id and redeemed_at is not null) then
   raise exception 'Redeem the paid booking ticket before starting';
 end if;
 return new;
end $$;
create trigger paid_session_requires_ticket before update of status on bookings for each row execute function arena_paid_session_guard();
revoke execute on function arena_paid_session_guard() from public,anon,authenticated;
