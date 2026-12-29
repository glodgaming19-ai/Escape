create table gateway_checkout_attempts (
  id uuid primary key,
  purpose text not null check (purpose in ('booking', 'extension')),
  target_id uuid not null,
  amount int not null check (amount>0),
  state text not null default 'starting'
    check (state in ('starting', 'identified', 'attached', 'failed', 'unknown', 'orphan', 'expired', 'review')),
  provider_order_id text unique check (provider_order_id ~ '^fg_[a-zA-Z0-9]{6,40}$'),
  provider_http_status int check (provider_http_status between 100 and 599),
  provider_response_status text check (provider_response_status in ('success','error','missing','unexpected')),
  stage text not null default 'checkout started',
  failed_validation text,
  error_code text,
  created_at timestamptz not null default now(),
  checked_at timestamptz,
  failed_at timestamptz
);
create index gateway_checkout_attempts_failures on gateway_checkout_attempts(failed_at desc)
  where failed_at is not null;
create index gateway_checkout_attempts_open on gateway_checkout_attempts(state, created_at);
alter table gateway_checkout_attempts enable row level security;
revoke all on gateway_checkout_attempts from public, anon, authenticated;
grant select, insert, update on gateway_checkout_attempts to service_role;

-- Save the usable order and transition the journal in the same transaction.
create function arena_checkout_attach(p_attempt uuid, p_expiry timestamptz, p_intent text)
returns void language plpgsql set search_path=public as $$
declare a gateway_checkout_attempts; due int;
begin
  select * into strict a from gateway_checkout_attempts where id=p_attempt for update;
  if a.state='attached' then return; end if;
  if a.state<>'identified' or a.provider_order_id is null then
    raise exception 'Checkout attempt is not ready';
  end if;
  if a.purpose='booking' then
    perform arena_gateway_attach(a.target_id,a.provider_order_id,a.amount,p_expiry,p_intent);
  else
    select e.amount into strict due from extension_requests e where id=a.target_id for update;
    if due<>a.amount then raise exception 'Extension amount changed'; end if;
    perform arena_attach_extension(a.target_id,a.provider_order_id,p_expiry,p_intent);
  end if;
  update gateway_checkout_attempts set state='attached', stage='ready' where id=a.id;
end $$;

-- A timeout from PostgREST may mean the attach committed. Serialize attachment
-- and cleanup against the same attempt and preserve the usable checkout in that case.
create function arena_checkout_fail(p_attempt uuid, p_order text, p_status int, p_response text, p_stage text,
  p_field text, p_code text, p_may_exist boolean)
returns text language plpgsql set search_path=public as $$
declare a gateway_checkout_attempts; next_state text; tracked_order text;
begin
  select * into strict a from gateway_checkout_attempts where id=p_attempt for update;
  if a.state not in ('starting','identified') then return a.state; end if;
  tracked_order:=coalesce(a.provider_order_id,p_order);
  if tracked_order is not null and exists(
    select 1 from gateway_checkout_attempts where provider_order_id=tracked_order and id<>a.id
    union all select 1 from gateway_orders where order_id=tracked_order
  ) then
    tracked_order:=null;
    p_code:='provider_order_id_already_registered';
  end if;
  next_state:=case when tracked_order is not null then 'orphan'
    when p_may_exist then 'unknown' else 'failed' end;
  update gateway_checkout_attempts set state=next_state,
    provider_order_id=tracked_order, provider_http_status=coalesce(p_status,a.provider_http_status),
    provider_response_status=coalesce(p_response,a.provider_response_status),
    stage=p_stage, failed_validation=p_field, error_code=p_code, failed_at=now()
    where id=a.id;
  if a.purpose='booking' then
    perform arena_gateway_failed(a.target_id);
  else
    update extension_requests set expires_at=now()
      where id=a.target_id and state='pending'
      and not exists(select 1 from gateway_orders where extension_id=a.target_id);
    perform arena_expire_extensions();
  end if;
  return next_state;
end $$;

revoke execute on function arena_checkout_attach(uuid,timestamptz,text),
  arena_checkout_fail(uuid,text,int,text,text,text,text,boolean) from public,anon,authenticated;
grant execute on function arena_checkout_attach(uuid,timestamptz,text),
  arena_checkout_fail(uuid,text,int,text,text,text,text,boolean) to service_role;
