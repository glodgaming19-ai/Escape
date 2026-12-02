-- Durable evidence for the last maintenance success and failure across serverless instances.
-- Only fixed stage identifiers and aggregate counts are recorded.
create table arena_maintenance_evidence(
  outcome text primary key check(outcome in ('success','failure')),
  finished_at timestamptz not null,
  duration_ms int not null check(duration_ms>=0),
  stage text not null check(stage in ('complete','session tick','extension expiry','checkout expiry','alerts or reconciliation','delivery retries')),
  reconciled int check(reconciled>=0)
);
alter table arena_maintenance_evidence enable row level security;
revoke all on arena_maintenance_evidence from public,anon,authenticated;
grant select,insert,update on arena_maintenance_evidence to service_role;

create function arena_record_maintenance(p_outcome text,p_duration int,p_stage text,p_reconciled int)
returns void language sql set search_path=public as $$
 insert into arena_maintenance_evidence(outcome,finished_at,duration_ms,stage,reconciled)
 values(p_outcome,clock_timestamp(),p_duration,p_stage,p_reconciled)
 on conflict(outcome) do update set finished_at=excluded.finished_at,duration_ms=excluded.duration_ms,
   stage=excluded.stage,reconciled=excluded.reconciled
 where arena_maintenance_evidence.finished_at < excluded.finished_at;
$$;

create function arena_monitoring_summary() returns jsonb
language sql stable set search_path=public as $$
 select jsonb_build_object(
   'activeReservations',(select count(*) from resource_reservations where upper(period)>now()),
   'gateway',(select jsonb_build_object(
     'pending',count(*) filter(where state='pending' and expires_at>now()),
     'expired',count(*) filter(where state='expired' or (state='pending' and expires_at<=now())),
     'review',count(*) filter(where state='review' and review_resolution is null),
     'lastVerified',max(verified_at) filter(where state='verified'),
     'lastWebhookVerification',max(verified_at) filter(where state='verified' and method='webhook'))
     from gateway_orders),
   'unlinked',(select count(*) from gateway_checkout_attempts
     where state in ('unknown','orphan','review') or
       (state in ('starting','identified') and created_at<now()-interval '2 minutes')),
   'delivery',(select jsonb_build_object(
     'pending',count(*) filter(where state in ('pending','sending')),
     'accepted',count(*) filter(where state='sent'),
     'failed',count(*) filter(where state='failed'),
     'emailRetry',count(*) filter(where channel='email' and state='failed' and attempts<=3
       and first_attempt_at>now()-interval '23 hours'))
     from ticket_deliveries),
   'operations',(select coalesce(jsonb_agg(to_jsonb(o) order by happened_at desc),'[]') from arena_operations o),
   'checkoutFailures',(select coalesce(jsonb_agg(to_jsonb(f) order by failed_at desc),'[]') from
     (select id,stage,failed_validation,error_code,provider_http_status,failed_at
      from gateway_checkout_attempts where failed_at is not null order by failed_at desc limit 8) f),
   'maintenance',(select coalesce(jsonb_agg(to_jsonb(m) order by finished_at desc),'[]') from arena_maintenance_evidence m)
 );
$$;
revoke execute on function arena_record_maintenance(text,int,text,int),arena_monitoring_summary() from public,anon,authenticated;
grant execute on function arena_record_maintenance(text,int,text,int),arena_monitoring_summary() to service_role;
