-- Customer verification is server-only. Secrets and tracking links are never stored here.
create table public.arena_customer_challenges (
  email_key text primary key,
  code_digest text not null,
  resend_after timestamptz not null,
  expires_at timestamptz not null,
  attempts int not null default 0,
  consumed boolean not null default false
);
create table public.arena_customer_sessions (
  token_digest text primary key,
  email text not null,
  expires_at timestamptz not null
);
create index arena_customer_session_expiry on public.arena_customer_sessions(expires_at);
create index arena_customer_challenge_expiry on public.arena_customer_challenges(expires_at);
create index arena_customer_bookings_lookup on public.bookings(lower(email),starts_at desc);
alter table public.arena_customer_challenges enable row level security;
alter table public.arena_customer_sessions enable row level security;
revoke all on public.arena_customer_challenges,public.arena_customer_sessions from public,anon,authenticated;
grant select,delete on public.arena_customer_sessions to service_role;

create function public.arena_customer_challenge(p_email_key text,p_digest text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  delete from arena_customer_challenges where expires_at < now()-interval '1 hour';
  delete from arena_customer_sessions where expires_at <= now();
  insert into arena_customer_challenges(email_key,code_digest,resend_after,expires_at)
    values(p_email_key,p_digest,now()+interval '60 seconds',now()+interval '10 minutes')
    on conflict(email_key) do update
    set code_digest=excluded.code_digest,resend_after=excluded.resend_after,
        expires_at=excluded.expires_at,attempts=0,consumed=false
    where arena_customer_challenges.resend_after<=now();
  return found;
end $$;

create function public.arena_customer_verify(p_email_key text,p_digest text,p_email text,p_session text)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare c arena_customer_challenges; expiry timestamptz;
begin
  select * into c from arena_customer_challenges where email_key=p_email_key for update;
  if not found or c.consumed or c.expires_at<=now() or c.attempts>=5 then return null; end if;
  update arena_customer_challenges set attempts=attempts+1,consumed=(c.code_digest=p_digest)
    where email_key=p_email_key;
  if c.code_digest<>p_digest then return null; end if;
  expiry:=now()+interval '30 minutes';
  insert into arena_customer_sessions(token_digest,email,expires_at) values(p_session,p_email,expiry);
  return expiry;
end $$;
revoke execute on function public.arena_customer_challenge(text,text),public.arena_customer_verify(text,text,text,text) from public,anon,authenticated;
grant execute on function public.arena_customer_challenge(text,text),public.arena_customer_verify(text,text,text,text) to service_role;

-- Available dates need only their first valid slot. Difficult or unavailable dates
-- use the original full-day function to retain its priority and diagnostic reason.
create function public.arena_availability_summary(p_plan text,p_day date,p_minutes int default null) returns jsonb
language plpgsql stable set search_path = public as $$
declare p gaming_packages; calendar jsonb; candidate int; slot jsonb;
begin
  select * into p from gaming_packages where id=p_plan and active;
  if not found then return arena_availability_day(p_plan,p_day,p_minutes); end if;
  calendar:=arena_schedule_day(p_day,p.platform,p.booking_mode);
  if calendar->>'reason' is not null or p_day<p.available_from or p_day>p.available_until then
    return arena_availability_day(p_plan,p_day,p_minutes);
  end if;
  for candidate in
    select m from (
      select generate_series((calendar->>'open')::int,(calendar->>'close')::int-1,15) m
      union
      select ceil(extract(epoch from ((upper(r.period) at time zone 'Asia/Kolkata')-p_day::timestamp))/60)::int
      from resource_reservations r where r.resources && arena_resource_set(p.platform,p.booking_mode)
        and upper(r.period)>(p_day::timestamp at time zone 'Asia/Kolkata')
        and upper(r.period)<((p_day+1)::timestamp at time zone 'Asia/Kolkata')
      union
      select floor(extract(epoch from ((now() at time zone 'Asia/Kolkata')-p_day::timestamp))/60)::int+1
        where p_day=(now() at time zone 'Asia/Kolkata')::date
    ) candidates
    where m >= (calendar->>'open')::int and m < (calendar->>'close')::int
      and (p_day::timestamp+make_interval(mins=>m)) at time zone 'Asia/Kolkata' > now()
    order by m
  loop
    slot := arena_availability_at(p_plan,(p_day::timestamp+make_interval(mins=>candidate)) at time zone 'Asia/Kolkata',p_minutes);
    if slot->>'state'='available' then
      return calendar||jsonb_build_object('slots',jsonb_build_array(slot-'period'));
    end if;
  end loop;
  return arena_availability_day(p_plan,p_day,p_minutes);
end $$;

create function public.arena_read_availability(p_kind text,p_plan text,p_first date default null,p_last date default null,
  p_preferred date default null,p_minutes int default null,p_start timestamptz default null,p_override boolean default false)
returns jsonb language plpgsql set search_path = public as $$
declare snapshot jsonb; quote jsonb; suggestion jsonb; summaries jsonb; cleanup_ms double precision; begin_at timestamptz:=clock_timestamp();
        today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  perform arena_expire_checkout();
  perform arena_expire_extensions();
  cleanup_ms := extract(epoch from (clock_timestamp()-begin_at))*1000;
  begin_at:=clock_timestamp();
  if p_kind='calendar' then
    if p_first is null or p_last is null or p_last-p_first not between 0 and 89 then raise exception 'Invalid range' using errcode='22023'; end if;
    select coalesce(jsonb_agg(arena_availability_summary(p_plan,p_first+i,p_minutes) order by i),'[]')
      into summaries from generate_series(0,p_last-p_first) i;
    select v into suggestion from jsonb_array_elements(summaries) v
      where (v->>'day')::date >= coalesce(p_preferred,p_first)
        and v->>'reason' is null and jsonb_array_length(v->'slots')>0 limit 1;
    if suggestion is null then suggestion:=arena_availability_next(p_plan,greatest(p_first,coalesce(p_preferred,p_first),p_last+1),p_minutes); end if;
    snapshot:=jsonb_build_object('days',(select coalesce(jsonb_agg(v-'slots'),'[]') from jsonb_array_elements(summaries) v),'next',suggestion);
  elsif p_kind='next' then
    snapshot:=jsonb_build_object('next',arena_availability_next(p_plan,coalesce(p_first,today),p_minutes));
  elsif p_kind in ('day','manual','time','manual-time') then
    if p_kind in ('time','manual-time') then
      quote:=arena_availability_at(p_plan,p_start,p_minutes,p_override);
    else
      quote:=arena_availability_day(p_plan,p_first,p_minutes);
    end if;
    if p_kind<>'time' and quote->>'reason' is not null then
      suggestion:=arena_availability_next(p_plan,coalesce(p_first,today),p_minutes);
      if p_kind in ('manual','manual-time') and quote->>'reason'='outside_period' and (suggestion is null or suggestion='null') and p_first>today then
        suggestion:=arena_availability_next(p_plan,today,p_minutes);
      end if;
    end if;
    snapshot:=quote-'period';
    if p_kind='manual-time' then
      snapshot:=snapshot||jsonb_build_object('slots',case when quote->>'state'='available' then jsonb_build_array(quote-'period') else '[]'::jsonb end);
    end if;
    if p_kind<>'time' then snapshot:=snapshot||jsonb_build_object('next',suggestion); end if;
  else raise exception 'Unknown availability operation' using errcode='22023';
  end if;
  return jsonb_build_object('data',snapshot,'cleanupMs',cleanup_ms,'availabilityMs',extract(epoch from (clock_timestamp()-begin_at))*1000);
end $$;
revoke execute on function public.arena_availability_summary(text,date,int),
  public.arena_read_availability(text,text,date,date,date,int,timestamptz,boolean) from public,anon,authenticated;
grant execute on function public.arena_availability_summary(text,date,int),
  public.arena_read_availability(text,text,date,date,date,int,timestamptz,boolean) to service_role;

-- Ownership always uses literal equality. Email punctuation cannot change the predicate.
create function public.arena_owned_bookings(p_email text,p_selector text default null)
returns setof public.bookings language sql stable set search_path = public as $$
  select b.* from public.bookings b where lower(b.email)=p_email
    and (p_selector is null or b.id::text=p_selector or b.reference=upper(p_selector));
$$;
revoke execute on function public.arena_owned_bookings(text,text) from public,anon,authenticated;
grant execute on function public.arena_owned_bookings(text,text) to service_role;
