-- V2 is independent of the read-only historical booking data. Preserve all V1 rows.
-- Serialize decisions across Vercel workers, including coupon counts and supplier edits.
create table public.rental_control (
 id boolean primary key default true check(id),
 revision bigint not null default 0,
 configuration jsonb
);
insert into public.rental_control default values;
create table public.rental_records (
 kind text not null check (kind in ('orders','requests','expenses')),
 id text not null, detail jsonb not null, primary key(kind,id)
);
create table public.rental_allocations (
 unit text not null, order_id text not null, reserved tstzrange not null,
 primary key(unit,order_id), check(not isempty(reserved)),
 exclude using gist (unit with =, reserved with &&)
);
create table public.rental_history (
 sequence bigint generated always as identity primary key, actor text not null,
 activity text not null, target text not null, created_at timestamptz default now()
);
alter table public.rental_control enable row level security;
alter table public.rental_records enable row level security;
alter table public.rental_allocations enable row level security;
alter table public.rental_history enable row level security;
revoke all on rental_control,rental_records,rental_allocations,rental_history from public,anon,authenticated;

create function rental_read() returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
 select jsonb_build_object('revision',revision,'config',configuration,
 'orders',coalesce((select jsonb_agg(detail order by detail->>'created' desc) from rental_records where kind='orders'),'[]'),
 'requests',coalesce((select jsonb_agg(detail order by detail->>'created' desc) from rental_records where kind='requests'),'[]'),
 'expenses',coalesce((select jsonb_agg(detail order by detail->>'created' desc) from rental_records where kind='expenses'),'[]'),
 'audit',coalesce((select jsonb_agg(h order by sequence desc) from (select * from rental_history order by sequence desc limit 500) h),'[]'))
 from rental_control where id
$$;
create function rental_commit(expected bigint, payload jsonb, operator_id text, event_name text, subject text)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare rec jsonb; k text;
begin
 update rental_control set revision=revision+1, configuration=payload->'config'
 where id and revision=expected;
 if not found then return false; end if;
 foreach k in array array['orders','requests','expenses'] loop
  for rec in select value from jsonb_array_elements(payload->k) loop
   insert into rental_records values(k,rec->>'id',rec) on conflict(kind,id) do update set detail=excluded.detail
    where rental_records.detail is distinct from excluded.detail;
  end loop;
 end loop;
 -- Rebuild only the live exclusion index. Orders retain their complete assignment history.
 delete from rental_allocations;
 insert into rental_allocations
 select u,detail->>'id',tstzrange(to_timestamp((detail->>'start')::numeric/1000),
 to_timestamp((detail->>'blockedUntil')::numeric/1000),'[)')
 from rental_records cross join lateral jsonb_array_elements_text(detail->'units') as u
 where kind='orders' and detail->>'status' not in ('Cancelled','Rejected','Expired','Completed','Inspected');
 insert into rental_history(actor,activity,target) values(operator_id,event_name,subject);
 return true;
end $$;
revoke all on function rental_read(),rental_commit(bigint,jsonb,text,text,text) from public,anon,authenticated;
grant execute on function rental_read(),rental_commit(bigint,jsonb,text,text,text) to service_role;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values ('rental-evidence','rental-evidence',false,4194304,array['image/webp']),
 ('rental-art','rental-art',true,4194304,array['image/webp']) on conflict(id) do nothing;

-- Public pages fetch configuration only. The server projects public fields.
create function rental_catalog() returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
 select configuration from rental_control where id
$$;
revoke all on function rental_catalog() from public,anon,authenticated;
grant execute on function rental_catalog() to service_role;

-- Carry across launch enquiries, including a submission arriving during migration.
do $$ begin
 if to_regclass('public.inbox') is not null then
  insert into rental_records(kind,id,detail)
  select 'requests',custom_details->>'id',custom_details from public.inbox
  where kind='rental-v2-enquiry' and custom_details->>'id' like 'ESC-ASK-%'
  on conflict do nothing;
 end if;
end $$;
create function public.rental_inbox_bridge() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if new.kind='rental-v2-enquiry' and new.custom_details->>'id' like 'ESC-ASK-%' then
  insert into rental_records values('requests',new.custom_details->>'id',new.custom_details) on conflict do nothing;
 end if;
 return new;
end $$;
revoke all on function rental_inbox_bridge() from public,anon,authenticated;
do $$ begin
 if to_regclass('public.inbox') is not null then
  create trigger rental_bridge after insert on public.inbox for each row execute function public.rental_inbox_bridge();
 end if;
end $$;

-- Uploads and document sends must not invalidate an administrator's open draft.
create function public.rental_log(operator_id uuid,event_name text,subject text)
returns void language sql security definer set search_path=public,pg_temp as $$
 insert into rental_history(actor,activity,target) values(operator_id::text,event_name,subject)
$$;
revoke all on function rental_log(uuid,text,text) from public,anon,authenticated;
grant execute on function rental_log(uuid,text,text) to service_role;

-- Keep restorable configuration versions, including the exact published policies.
create table public.rental_versions(
 revision bigint primary key, configuration jsonb not null, saved_at timestamptz not null default now()
);
alter table public.rental_versions enable row level security;
revoke all on rental_versions from public,anon,authenticated;
create function public.rental_version_snapshot() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if old.configuration is distinct from new.configuration then
  insert into rental_versions(revision,configuration) values(new.revision,new.configuration);
 end if;
 return new;
end $$;
revoke all on function rental_version_snapshot() from public,anon,authenticated;
create trigger rental_versions_update after update on public.rental_control for each row execute function public.rental_version_snapshot();
