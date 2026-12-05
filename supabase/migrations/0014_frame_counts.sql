-- 0014_frame_counts: how many views each company has taken from the configurator
-- today ("Use this view", POST /api/frames/current; lib/frame-limits.ts).
--
-- One row per company per day (UTC), written by one atomic upsert in the request
-- itself (no timers, no jobs): `used` is the day's views, `minute` the minute of
-- the last one (minutes since the epoch) and `minute_used` the views in that
-- minute. The upsert adds a view only while both the day's allowance and the
-- per-minute limit have room, so two requests at once can never both take the
-- last one. A view the configurator didn't send is given back to the day.
-- Nothing reads an old day; its row simply stays (a few bytes a company a day).
--
-- Every member of the company writes the company's row (it is the company's
-- count, not a person's); nobody reads or writes another company's. Staff
-- working inside a client count against that client. Client work: environment
-- and row level security as 0004, 0006, 0010 and 0012 (Preview and Production
-- share the database and count apart).
-- Idempotent. Run once by scripts/migrate.mjs as studio_app.

create table if not exists studio.frame_counts (
  environment text not null default 'production',
  org_id text not null,
  day text not null,
  used integer not null default 0,
  minute bigint not null,
  minute_used integer not null default 0,
  updated_at bigint not null,
  primary key (environment, org_id, day)
);

do $$
begin
  -- New rows take the request's environment (null, and so refused, without one).
  alter table studio.frame_counts alter column environment set default studio.request_env();
  if not exists (select 1 from pg_constraint where conname = 'frame_counts_environment_ck') then
    alter table studio.frame_counts add constraint frame_counts_environment_ck check (environment in ('production', 'preview', 'development'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'frame_counts_shape_ck') then
    alter table studio.frame_counts add constraint frame_counts_shape_ck check (
      day ~ '^\d{4}-\d{2}-\d{2}$' and used >= 0 and minute >= 0 and minute_used >= 0 and updated_at > 0);
  end if;
  alter table studio.frame_counts enable row level security;
  alter table studio.frame_counts force row level security;
end
$$;

drop policy if exists member_orgs on studio.frame_counts;
create policy member_orgs on studio.frame_counts for all
  using (environment = (select studio.request_env())
    and ((select studio.request_is_staff()) or org_id = any (coalesce((select studio.request_orgs()), '{}'::text[]))))
  with check (environment = (select studio.request_env())
    and ((select studio.request_is_staff()) or org_id = any (coalesce((select studio.request_orgs()), '{}'::text[]))));

-- Nothing for anyone else (as 0001, 0002, 0012 and 0013 for their objects).
revoke all on studio.frame_counts from public;
do $$
declare api_role text;
begin
  foreach api_role in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = api_role) then
      execute format('revoke all on studio.frame_counts from %I', api_role);
    end if;
  end loop;
end
$$;
