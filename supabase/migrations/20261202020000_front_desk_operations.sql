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
 elsif b.status not in ('confirmed','ready','rescheduled','expired') then state:='wrong_time';
 else
   until:=started+make_interval(mins=>b.minutes);
   local_date:=(started at time zone 'Asia/Kolkata')::date;
   select value->'settings' into settings from website_settings where id=1;
   schedule_window:=arena_window(local_date,b.platform);
   desired:=arena_period(started,b.platform,b.minutes);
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
     where r.booking_id is distinct from b.id and r.period && desired limit 1;
   if conflict is null then
     select reference into conflict from bookings where id<>b.id and status='started'
       and (session_end>started or session_paused_at is not null) limit 1;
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

-- Legacy caller retained. Gateway orders stay available for late reconciliation.
create or replace function arena_cancel_unpaid_bookings(p_ids uuid[],p_actor uuid)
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
      exists(select from gateway_orders where booking_id=b.id and state in ('verified','review')) or
      exists(select from payments where booking_id=b.id) then
     raise exception 'Only pending unpaid bookings without payment activity can be cancelled in bulk';
   end if;
   perform arena_admin_booking(b.id,'cancelled',p_actor,null);
   changed:=changed+1;
 end loop;
 if changed<>cardinality(p_ids) then raise exception 'Booking selection changed'; end if;
 return changed;
end $$;

alter table bookings alter column email drop not null;
alter table bookings add column whatsapp_phone text check (whatsapp_phone is null or whatsapp_phone ~ '^\+91[6-9][0-9]{9}$');
alter table bookings add column offline_method text check (offline_method in ('cash','upi','other','complimentary'));
alter table payments add column offline_method text check (offline_method in ('cash','upi','other','complimentary')),
 add column staff_note text;

create function arena_record_offline_payment(p_id uuid,p_actor uuid,p_method text,p_amount int,p_reference text,p_notes text)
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
   total=case when p_method='complimentary' then 0 else total end
   where id=b.id;
 insert into booking_status_history(booking_id,status) values(b.id,'confirmed');
 insert into audit_logs(actor,action,target) values(p_actor,'record '||p_method||' payment · '||coalesce(p_notes,''),b.reference);
end $$;

create function arena_reverse_offline_payment(p_id uuid,p_actor uuid,p_notes text)
returns void language plpgsql set search_path=public as $$
declare b bookings; due int;
begin
 if not exists(select from profiles where id=p_actor and role='admin') or
    coalesce(length(trim(p_notes)),0) not between 5 and 500 then raise exception 'A correction reason is required'; end if;
 select * into strict b from bookings where id=p_id for update;
 if b.payment<>'received' or b.offline_method is null or b.status in ('started','completed') or
    exists(select from gaming_tickets where booking_id=b.id and redeemed_at is not null) or
    exists(select from gateway_orders where booking_id=b.id and state in ('verified','review')) then
   raise exception 'Payment requires staff review';
 end if;
 select coalesce(sum(amount),0) into due from payments where booking_id=b.id;
 if due>0 then insert into payments(booking_id,amount,offline_method,staff_note) values(b.id,-due,b.offline_method,p_notes); end if;
 update bookings set payment='refunded',status='cancelled' where id=b.id;
 delete from resource_reservations where booking_id=b.id;
 insert into booking_status_history(booking_id,status) values(b.id,'cancelled');
 insert into audit_logs(actor,action,target) values(p_actor,'offline reversal · '||trim(p_notes),b.reference);
end $$;
revoke execute on function arena_record_offline_payment(uuid,uuid,text,int,text,text),
 arena_reverse_offline_payment(uuid,uuid,text) from public,anon,authenticated;
grant execute on function arena_record_offline_payment(uuid,uuid,text,int,text,text),
 arena_reverse_offline_payment(uuid,uuid,text) to service_role;

create function arena_cancel_unpaid_report(p_ids uuid[],p_actor uuid)
returns jsonb language plpgsql set search_path=public as $$
declare row_id uuid; b bookings; why text; issues jsonb:='[]';
begin
 if coalesce(cardinality(p_ids),0) not between 1 and 50 or not exists(select from profiles where id=p_actor and role='admin')
 or cardinality(p_ids)<>(select count(distinct id) from unnest(p_ids) id) then raise exception 'Invalid cancellation selection'; end if;
 for row_id in select id from unnest(p_ids) id order by id loop
   select * into b from bookings where id=row_id for update;
   why:=case when not found then 'Booking no longer exists'
     when b.archived_at is not null then 'Booking is archived'
     when b.payment<>'unpaid' then 'Booking has payment activity'
     when b.status not in ('pending','under review') then 'Booking is '||b.status
     when b.upi_state='submitted' then 'Transfer is awaiting review'
     when exists(select from gateway_orders where booking_id=b.id and state in ('verified','review')) then 'Gateway payment needs reconciliation'
     when exists(select from payments where booking_id=b.id) then 'Booking has ledger entries' end;
   if why is not null then issues:=issues||jsonb_build_array(jsonb_build_object('reference',b.reference,'reason',why)); end if;
 end loop;
 if jsonb_array_length(issues)>0 then return jsonb_build_object('count',0,'issues',issues); end if;
 return jsonb_build_object('count',arena_cancel_unpaid_bookings(p_ids,p_actor),'issues',issues);
end $$;

create function arena_front_desk_book(p jsonb,p_actor uuid)
returns bookings language plpgsql set search_path=public as $$
declare pack gaming_packages; b bookings; c uuid; e text:=lower(nullif(p->>'email',''));
 start_at timestamptz:=(p->>'start')::timestamptz; selected_slot jsonb; mins int;
 due int; discount_value int:=coalesce((p->>'discount')::int,0); extra int:=coalesce((p->>'extra')::int,0);
 delivery_channel text:=nullif(p->>'delivery','in_person'); method text:=p->>'method';
begin
 if not exists(select from profiles where id=p_actor and role='admin') then raise exception 'Admin required'; end if;
 perform arena_expire_checkout();
 perform 1 from website_settings where id=1 for share;
 select * into strict pack from gaming_packages where id=p->>'plan' and active for share;
 selected_slot:=arena_slot_at(start_at,pack.id);
 mins:=coalesce((p->>'minutes')::int,pack.minutes);
 if selected_slot is null or selected_slot->>'state'<>'available' or mins<1 or mins>1440 or arena_period(start_at,pack.platform,mins) is null
 or (delivery_channel in ('email','both') and e is null) or (delivery_channel in ('whatsapp','both') and coalesce(nullif(p->>'whatsapp',''),nullif(p->>'phone','')) is null)
 or discount_value<0 or extra<0 then raise exception 'Booking details or slot unavailable'; end if;
 due:=arena_package_price(pack)-discount_value+extra;
 if discount_value>arena_package_price(pack) or (method is distinct from 'complimentary' and due<=0) then raise exception 'Invalid total'; end if;
 if e is not null then insert into customers(email,name) values(e,p->>'name')
   on conflict(email) do update set name=excluded.name returning id into c; end if;
 insert into bookings(reference,tracking_hash,customer_id,name,email,phone,instagram,plan_id,plan_name,platform,minutes,
  base_price,discount,additional_charges,total,starts_at,ends_at,notes,internal_notes,delivery_preference,whatsapp_phone,payment_required,checkout_expires_at)
 values(p->>'reference',p->>'hash',c,p->>'name',e,p->>'phone',p->>'instagram',pack.id,pack.name,pack.platform,mins,
  pack.price,pack.price-arena_package_price(pack)+discount_value,extra,due,start_at,start_at+make_interval(mins=>mins),
  p->>'notes',p->>'internal',delivery_channel,p->>'whatsapp',method is not distinct from 'famgateway',
  case when method='famgateway' then least(start_at,now()+interval '5 minutes') end) returning * into b;
 insert into resource_reservations(booking_id,period,kind) values(b.id,arena_period(start_at,pack.platform,mins),'booking');
 insert into booking_status_history(booking_id,status) values(b.id,'pending');
 if (p->>'automated')::boolean then
   insert into ticket_deliveries(booking_id,channel)
    select b.id,x from unnest(array['email','whatsapp']) x where delivery_channel in (x,'both');
 end if;
 if method in ('cash','upi','other','complimentary') then
   perform arena_record_offline_payment(b.id,p_actor,method,(p->>'received')::int,nullif(p->>'utr',''),p->>'paymentNote');
 end if;
 insert into audit_logs(actor,action,target) values(p_actor,'front desk booking',b.reference);
 select * into strict b from bookings where id=b.id;
 return b;
end $$;

create function arena_infrastructure_health() returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
declare storage_stats jsonb;
begin
 if to_regclass('storage.objects') is not null then
   execute $q$select coalesce(jsonb_agg(to_jsonb(b)),'[]') from (
    select bucket_id bucket,count(*) files,sum(case when metadata->>'size' ~ '^[0-9]+$'
     then (metadata->>'size')::numeric end) bytes
    from storage.objects group by bucket_id order by 3 desc nulls last
   ) b$q$ into storage_stats;
 end if;
 return jsonb_build_object(
 'database_bytes',pg_database_size(current_database()),
 'tables',(select count(*) from pg_tables where schemaname='public'),
 'largest',(select coalesce(jsonb_agg(to_jsonb(s)), '[]') from
    (select relname name,pg_total_relation_size(relid) bytes from pg_stat_user_tables where schemaname='public' order by 2 desc limit 8) s),
 'bookings',(select count(*) from public.bookings),
 'customers',(select count(*) from public.customers),
 'payments',(select count(*) from public.payments),
 'tickets',(select count(*) from public.gaming_tickets),
 'archived',(select count(*) from public.bookings where archived_at is not null),
 'sessions',(select count(*) from public.bookings where status='started' and (session_end>now() or session_paused_at is not null)),
 'audit_entries',(select count(*) from public.audit_logs),
 'storage',storage_stats
 );
end
$$;
revoke all on function arena_cancel_unpaid_report(uuid[],uuid),arena_front_desk_book(jsonb,uuid),arena_infrastructure_health() from public,anon,authenticated;
grant execute on function arena_cancel_unpaid_report(uuid[],uuid),arena_front_desk_book(jsonb,uuid),arena_infrastructure_health() to service_role;

alter table ticket_deliveries add column last_attempt_at timestamptz, add column sent_at timestamptz, add column failure_reason text;
create or replace function arena_claim_ticket_delivery(p_booking uuid,p_email boolean,p_whatsapp boolean)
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
   update ticket_deliveries d set state='sending', attempts=d.attempts+1,last_attempt_at=now(),
     claim_id=gen_random_uuid(),next_attempt_at=now()+interval '2 minutes'
   from due where d.booking_id=due.booking_id and d.channel=due.channel returning d.*
 )
 select c.booking_id,c.channel,c.claim_id,c.attempts,b.reference,b.email,coalesce(b.whatsapp_phone,b.phone),b.tracking_hash
 from claimed c join bookings b on b.id=c.booking_id;
end $$;
