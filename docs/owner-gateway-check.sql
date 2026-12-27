-- Optional one-use diagnostic. Apply once only after approval.
begin;
create table public.owner_gateway_check (
  singleton boolean primary key default true check (singleton),
  requested_by uuid not null,
  started_at timestamptz not null default now(),
  amount_paise integer not null default 100 check (amount_paise = 100),
  provider_id text unique check (provider_id ~ '^fg_[A-Za-z0-9]{6,40}$'),
  deadline bigint,
  transaction_id text check (transaction_id ~ '^[A-Za-z0-9_-]{1,100}$'),
  utr text check (utr ~ '^[0-9]{12}$'),
  verified_at timestamptz,
  check ((transaction_id is null) = (utr is null)),
  check (transaction_id is null or deadline is not null),
  check (deadline is null or provider_id is not null),
  check (verified_at is null or utr is not null)
);
alter table public.owner_gateway_check enable row level security;
revoke all on public.owner_gateway_check from public, anon, authenticated, service_role;
grant select, insert(requested_by), update(provider_id,deadline,transaction_id,utr,verified_at)
  on public.owner_gateway_check to service_role;
commit;
