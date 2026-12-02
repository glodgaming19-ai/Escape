create function arena_ticket_scan(p_code text,p_redeem boolean,p_override text,p_actor uuid,p_override_reason text) returns jsonb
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
 elsif t.expires_at<=started then state:='expired';
 elsif b.status not in ('confirmed','ready','rescheduled','expired') then state:='wrong_time';
 else
   reason:=case
     when b.ends_at<=started or b.status='expired' then 'too_late'
     when started<b.starts_at then 'too_early'
   end;
   if reason is not null and (
     not p_redeem or p_override is distinct from reason or
     coalesce(char_length(trim(p_override_reason)),0) not between 5 and 240 or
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
       insert into audit_logs(actor,action,target) values(p_actor,case when reason is not null then 'override ticket window: '||reason||' · '||trim(p_override_reason) else 'redeem ticket' end,b.reference);
       state:='activated';
     exception when exclusion_violation then
       state:='resource_unavailable';
     end;
   end if;
 end if;
 return jsonb_build_object('state',state,'reason',reason,'reference',b.reference,'name',b.name,'plan',b.plan_name,'platform',b.platform,
   'minutes',b.minutes,'starts_at',b.starts_at,'ends_at',b.ends_at,'checked_in_at',case when state='activated' then started else t.redeemed_at end,
   'session_end',case when state='activated' then until else b.session_end end);
end $$;

create or replace function arena_ticket_scan(p_code text,p_redeem boolean,p_override text,p_actor uuid)
returns jsonb language sql set search_path=public as $$
 select arena_ticket_scan(p_code,p_redeem,null,p_actor,null);
$$;

create function arena_cancel_unpaid_bookings(p_ids uuid[],p_actor uuid)
returns int language plpgsql set search_path=public as $$
declare b bookings; changed int:=0;
begin
 if coalesce(cardinality(p_ids),0) not between 1 and 50 or
   not exists(select from profiles where id=p_actor and role='admin') then
   raise exception 'Invalid cancellation selection';
 end if;
 for b in select * from bookings where id=any(p_ids) order by id for update loop
   if b.archived_at is not null or b.payment<>'unpaid' or
      b.status not in ('pending','under review') or b.upi_state='submitted' or
      exists(select from gateway_orders where booking_id=b.id) or
      exists(select from payments where booking_id=b.id) then
     raise exception 'Only pending unpaid bookings without payment activity can be cancelled in bulk';
   end if;
   perform arena_admin_booking(b.id,'cancelled',p_actor,null);
   changed:=changed+1;
 end loop;
 if changed<>cardinality(p_ids) then raise exception 'Booking selection changed'; end if;
 return changed;
end $$;

revoke execute on function arena_ticket_scan(text,boolean,text,uuid,text),
 arena_cancel_unpaid_bookings(uuid[],uuid) from public,anon,authenticated;
grant execute on function arena_ticket_scan(text,boolean,text,uuid,text),
 arena_cancel_unpaid_bookings(uuid[],uuid) to service_role;

create function arena_update_contact_phone(p_phone text)
returns void language plpgsql set search_path=public as $$
begin
 if p_phone is null or p_phone !~ '^\+91[6-9][0-9]{9}$' then
   raise exception 'Invalid public contact number';
 end if;
 update website_settings set value=jsonb_set(
   value, '{settings}', coalesce(value->'settings','{}'::jsonb) || jsonb_build_object('contactPhone',p_phone)
 ) where id=1;
 if not found then raise exception 'Website settings unavailable'; end if;
end $$;
revoke execute on function arena_update_contact_phone(text) from public,anon,authenticated;
grant execute on function arena_update_contact_phone(text) to service_role;
