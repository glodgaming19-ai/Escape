alter table bookings add column phone text check (phone is null or phone ~ '^\+91[6-9][0-9]{9}$'),
  add column payment_required boolean not null default false,
  add column checkout_expires_at timestamptz,
  add column upi_reference text check (upi_reference is null or upi_reference ~ '^[0-9]{12}$'),
  add column upi_state text check (upi_state is null or upi_state in ('submitted','rejected','verified'));

create unique index verified_upi_reference on bookings(upi_reference) where upi_state='verified';
alter table inbox add column phone text check (phone is null or phone ~ '^\+91[6-9][0-9]{9}$'),
  add column custom_details jsonb;
alter table giveaway_entries add column booking_id uuid references bookings on delete cascade unique;

create function arena_expire_checkout() returns void language sql set search_path=public as $$
  with expired as (
    update bookings set status='expired'
    where payment_required and payment='unpaid' and (upi_state is null or upi_state='rejected')
      and status in ('pending','under review') and checkout_expires_at <= now()
    returning id
  ), released as (
    delete from resource_reservations where booking_id in (select id from expired)
  )
  insert into booking_status_history(booking_id,status) select id,'expired' from expired;
$$;

create function arena_book_checkout(
 p_plan text,p_start timestamptz,p_name text,p_email text,p_phone text,p_instagram text,
 p_notes text,p_hash text,p_reference text,p_eligible boolean,p_expected int,p_payment_required boolean
) returns bookings language plpgsql set search_path=public as $$
declare b bookings;
begin
  if p_phone is null then raise exception 'Phone required'; end if;
  perform arena_expire_checkout();
  b := arena_book(p_plan,p_start,p_name,p_email,p_instagram,p_notes,p_hash,p_reference,p_eligible,p_expected);
  update bookings set phone=p_phone,payment_required=p_payment_required and b.total>0,
    checkout_expires_at=case when p_payment_required and b.total>0 then least(now()+interval '15 minutes',b.starts_at) end
  where id=b.id returning * into b;
  return b;
end $$;

create function arena_submit_upi(p_hash text,p_reference text) returns void language plpgsql set search_path=public as $$
declare b bookings;
begin
  select * into strict b from bookings where tracking_hash=p_hash for update;
  if not b.payment_required or b.payment<>'unpaid' or b.status not in ('pending','under review') then
    raise exception 'Checkout unavailable';
  end if;
  if b.upi_state='submitted' then
    if b.upi_reference=p_reference then return; end if;
    raise exception 'Payment already submitted';
  end if;
  if b.checkout_expires_at<=now() then raise exception 'Checkout expired'; end if;
  update bookings set upi_reference=p_reference,upi_state='submitted',status='under review' where id=b.id;
  insert into booking_status_history(booking_id,status) values(b.id,'UPI payment submitted for verification');
  insert into notifications(message) values('Verify UPI payment for '||b.reference);
end $$;

create function arena_checkout_guard() returns trigger language plpgsql set search_path=public as $$
begin
  if new.payment_required and
    ((new.status='confirmed' and new.payment<>'received' and old.status is distinct from new.status)
    or (new.payment='received' and new.upi_state is distinct from 'verified')) then
      raise exception 'UPI payment verification required';
  end if;
  return new;
end $$;
create trigger checkout_guard before update on bookings for each row execute function arena_checkout_guard();

create function arena_review_upi(p_id uuid,p_actor uuid,p_approved boolean,p_amount int,p_reference text) returns void language plpgsql set search_path=public as $$
declare b bookings;
begin
  select * into strict b from bookings where id=p_id for update;
  if not b.payment_required or b.upi_state is distinct from 'submitted' or b.payment<>'unpaid' or b.status<>'under review' then
    raise exception 'Payment is not awaiting review';
  end if;
  if p_approved is true then
    if p_amount is distinct from b.total or p_reference is distinct from b.upi_reference or b.starts_at<=now() then
      raise exception 'Amount, UTR or session time does not match';
    end if;
    update bookings set upi_state='verified',payment='received',status='confirmed' where id=b.id;
    insert into payments(booking_id,amount) values(b.id,b.total);
    insert into booking_status_history(booking_id,status) values(b.id,'confirmed');
  else
    update bookings set upi_state='rejected',status='pending',
      checkout_expires_at=least(now()+interval '15 minutes',b.starts_at) where id=b.id;
    insert into booking_status_history(booking_id,status) values(b.id,'UPI reference rejected');
  end if;
  insert into audit_logs(actor,action,target) values(p_actor,case when p_approved then 'verify UPI' else 'reject UPI' end,b.reference);
end $$;

create function arena_enter_after_play(p_hash text) returns void language plpgsql set search_path=public as $$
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
    or b.session_end-b.session_start<interval '30 minutes' or b.minutes<30 then
      raise exception 'At least 30 completed minutes required' using errcode='42501';
  end if;
  insert into giveaway_entries(name,email,booking_id,status) values(b.name,b.email,b.id,'verified');
  insert into notifications(message) values('New eligible giveaway entry for '||b.reference);
end $$;

revoke execute on function arena_enter(text,text) from service_role;
revoke execute on function arena_expire_checkout(),arena_book_checkout(text,timestamptz,text,text,text,text,text,text,text,boolean,int,boolean),
 arena_submit_upi(text,text),arena_review_upi(uuid,uuid,boolean,int,text),arena_enter_after_play(text),arena_checkout_guard() from public,anon,authenticated;
grant execute on function arena_expire_checkout(),arena_book_checkout(text,timestamptz,text,text,text,text,text,text,text,boolean,int,boolean),
 arena_submit_upi(text,text),arena_review_upi(uuid,uuid,boolean,int,text),arena_enter_after_play(text) to service_role;

create or replace function arena_delete_customer(p_id uuid,p_actor uuid) returns void language plpgsql set search_path=public as $$
declare c customers;
begin
 select * into strict c from customers where id=p_id for update;
 if exists(select from bookings where customer_id=p_id and status in ('pending','under review','confirmed','ready','started','rescheduled')) then raise exception 'Resolve open bookings before deleting customer data'; end if;
 delete from inbox where email=c.email or booking_id in (select id from bookings where customer_id=p_id);
 update giveaway_entries set name='Deleted customer',email='deleted-'||id::text||'@escape.invalid',status='disqualified',reason='Customer data removed' where email=c.email;
 update bookings set name='Deleted customer',email='',phone=null,instagram=null,notes=null,internal_notes=null,tracking_hash='deleted-'||id::text where customer_id=p_id;
 delete from customers where id=p_id;
 insert into audit_logs(actor,action,target) values(p_actor,'anonymize customer',p_id::text);
end $$;
