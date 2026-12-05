-- 0015_frame_views: which views each company has taken from the configurator
-- today, so the day's allowance counts distinct views, not requests (owner,
-- 2026-12-06; lib/frame-limits.ts).
--
-- One row per company, day (UTC) and view. `view_key` is a hash of the view's
-- reference (car, trim, colour, lighting, view, frame; the interior's look
-- angle): the same reference is the same view. A view is written here once the
-- configurator has sent it and the Studio kept it. Taking a view already here
-- again that day is free for the day (studio.frame_counts.used does not move);
-- it still counts towards the minute. Nothing reads an old day; its rows stay.
--
-- Client work: environment and row level security as 0014 (Preview and
-- Production share the database and count apart); members of the company, or
-- staff working inside it, and nobody else.
-- Idempotent. Run once by scripts/migrate.mjs as studio_app.

create table if not exists studio.frame_views (
  environment text not null default 'production',
  org_id text not null,
  day text not null,
  view_key text not null,
  created_at bigint not null,
  primary key (environment, org_id, day, view_key)
);

do $$
begin
  -- New rows take the request's environment (null, and so refused, without one).
  alter table studio.frame_views alter column environment set default studio.request_env();
  if not exists (select 1 from pg_constraint where conname = 'frame_views_environment_ck') then
    alter table studio.frame_views add constraint frame_views_environment_ck check (environment in ('production', 'preview', 'development'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'frame_views_shape_ck') then
    alter table studio.frame_views add constraint frame_views_shape_ck check (
      day ~ '^\d{4}-\d{2}-\d{2}$' and view_key ~ '^[0-9a-f]{32}$' and created_at > 0);
  end if;
  alter table studio.frame_views enable row level security;
  alter table studio.frame_views force row level security;
end
$$;

drop policy if exists member_orgs on studio.frame_views;
create policy member_orgs on studio.frame_views for all
  using (environment = (select studio.request_env())
    and ((select studio.request_is_staff()) or org_id = any (coalesce((select studio.request_orgs()), '{}'::text[]))))
  with check (environment = (select studio.request_env())
    and ((select studio.request_is_staff()) or org_id = any (coalesce((select studio.request_orgs()), '{}'::text[]))));

-- Nothing for anyone else (as 0014).
revoke all on studio.frame_views from public;
do $$
declare api_role text;
begin
  foreach api_role in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = api_role) then
      execute format('revoke all on studio.frame_views from %I', api_role);
    end if;
  end loop;
end
$$;
