-- 0016_usage_counts: how much each company has uploaded and generated today, beyond
-- its credits (owner, 2026-12-12: limits come from the client's Nmesis plan;
-- lib/usage-limits.ts).
--
-- One row per company, day (UTC) and kind ('generation' or 'upload'), written by
-- one atomic upsert in the request itself (no timers, no jobs), as 0014's frame
-- counts: `used` is the day's generations or uploaded files, `bytes` the day's
-- uploaded bytes (0 for generations), `minute` the minute of the last one
-- (minutes since the epoch) and `minute_used` how many in that minute. The upsert
-- adds only while the day's allowance, the day's bytes and the per-minute limit
-- all have room, so two requests at once can never both take the last one. A
-- generation the credits refuse is given back. Nothing reads an old day; its rows
-- simply stay (a few bytes a company a day).
--
-- Every member of the company writes the company's rows (they are the company's
-- counts, not a person's); nobody reads or writes another company's. Staff
-- working inside a client count against that client. Client work: environment
-- and row level security as 0014 (Preview and Production share the database and
-- count apart).
-- Idempotent. Run once by scripts/migrate.mjs as studio_app.

create table if not exists studio.usage_counts (
  environment text not null default 'production',
  org_id text not null,
  day text not null,
  kind text not null,
  used integer not null default 0,
  bytes bigint not null default 0,
  minute bigint not null,
  minute_used integer not null default 0,
  updated_at bigint not null,
  primary key (environment, org_id, day, kind)
);

do $$
begin
  -- New rows take the request's environment (null, and so refused, without one).
  alter table studio.usage_counts alter column environment set default studio.request_env();
  if not exists (select 1 from pg_constraint where conname = 'usage_counts_environment_ck') then
    alter table studio.usage_counts add constraint usage_counts_environment_ck check (environment in ('production', 'preview', 'development'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'usage_counts_shape_ck') then
    alter table studio.usage_counts add constraint usage_counts_shape_ck check (
      day ~ '^\d{4}-\d{2}-\d{2}$' and kind in ('generation', 'upload')
      and used >= 0 and bytes >= 0 and minute >= 0 and minute_used >= 0 and updated_at > 0);
  end if;
  alter table studio.usage_counts enable row level security;
  alter table studio.usage_counts force row level security;
end
$$;

drop policy if exists member_orgs on studio.usage_counts;
create policy member_orgs on studio.usage_counts for all
  using (environment = (select studio.request_env())
    and ((select studio.request_is_staff()) or org_id = any (coalesce((select studio.request_orgs()), '{}'::text[]))))
  with check (environment = (select studio.request_env())
    and ((select studio.request_is_staff()) or org_id = any (coalesce((select studio.request_orgs()), '{}'::text[]))));

-- Nothing for anyone else (as 0014 and 0015).
revoke all on studio.usage_counts from public;
do $$
declare api_role text;
begin
  foreach api_role in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = api_role) then
      execute format('revoke all on studio.usage_counts from %I', api_role);
    end if;
  end loop;
end
$$;
