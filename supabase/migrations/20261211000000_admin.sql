-- Glowtime / Glowlog — Phase 4: admin panel
-- Run this AFTER 20261210000000_init.sql (Supabase → SQL Editor → paste → Run).
--
-- Staff functions now need TWO things: the 'admin' role AND a session that has
-- passed two-step login (JWT claim aal = 'aal2'). A stolen password alone can't
-- open the admin panel. They still return counts and account details only:
-- never photos, notes or routine text.
--
-- Account changes (disable, enable, delete) run in server code with the
-- service role, which also writes the audit log (app/admin/actions.ts).

-------------------------------------------------------------------------------
-- Gate: admin role + two-step login
-------------------------------------------------------------------------------
create function public.assert_staff()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if coalesce((select auth.jwt()) ->> 'aal', '') <> 'aal2' then
    raise exception 'mfa_required'
      using errcode = '42501', hint = 'Verify your two-step login code to use the admin panel.';
  end if;
end;
$$;

-------------------------------------------------------------------------------
-- Dashboard counts
-------------------------------------------------------------------------------
drop function public.admin_metrics();

create function public.admin_metrics()
returns table (
  total_users        bigint,
  onboarded_users    bigint,
  new_users_7d       bigint,
  active_users_7d    bigint,   -- saved a photo in the last 7 days
  users_with_photos  bigint,
  reached_unlock     bigint,   -- has photos spanning at least their unlock day
  disabled_users     bigint,
  photos_total       bigint,
  photos_today       bigint    -- since midnight UTC
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_staff();
  return query
  with journeys as (
    select ph.user_id, min(e.entry_date) as first_day, max(e.entry_date) as last_day
    from public.photos ph
    join public.daily_entries e on e.id = ph.entry_id
    group by ph.user_id
  )
  select
    (select count(*) from public.profiles),
    (select count(*) from public.profiles where onboarded_at is not null),
    (select count(*) from public.profiles where created_at > now() - interval '7 days'),
    (select count(distinct user_id) from public.photos where created_at > now() - interval '7 days'),
    (select count(*) from journeys),
    (select count(*) from journeys j join public.profiles p on p.id = j.user_id
      where j.last_day - j.first_day + 1 >= p.unlock_day),
    (select count(*) from public.profiles where status = 'disabled'),
    (select count(*) from public.photos),
    (select count(*) from public.photos where created_at >= date_trunc('day', now()));
end;
$$;

-------------------------------------------------------------------------------
-- User list: account details and counts only
-------------------------------------------------------------------------------
drop function public.admin_list_users();

create function public.admin_list_users()
returns table (
  id              uuid,
  email           text,
  display_name    text,
  status          text,
  created_at      timestamptz,
  last_sign_in_at timestamptz,
  last_photo_at   timestamptz,
  photo_count     bigint,
  journey_days    int,       -- days from first to latest photo, inclusive (0 = no photos)
  unlock_day      int,
  onboarded       boolean,
  is_admin        boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_staff();
  return query
  select
    p.id,
    u.email::text,
    p.display_name,
    p.status,
    p.created_at,
    u.last_sign_in_at,
    stats.last_photo_at,
    coalesce(stats.photo_count, 0),
    coalesce(stats.last_day - stats.first_day + 1, 0),
    p.unlock_day,
    p.onboarded_at is not null,
    exists (select 1 from public.user_roles r where r.user_id = p.id and r.role = 'admin')
  from public.profiles p
  join auth.users u on u.id = p.id
  left join lateral (
    select count(*) as photo_count,
           max(ph.created_at) as last_photo_at,
           min(e.entry_date) as first_day,
           max(e.entry_date) as last_day
    from public.photos ph
    join public.daily_entries e on e.id = ph.entry_id
    where ph.user_id = p.id
  ) stats on true
  order by p.created_at desc;
end;
$$;

-------------------------------------------------------------------------------
-- Audit log reader (writes happen only through the service role)
-------------------------------------------------------------------------------
create function public.admin_audit_log(max_rows int default 200)
returns table (
  id            bigint,
  created_at    timestamptz,
  actor_email   text,
  action        text,
  target_id     uuid,
  target_email  text,         -- null once the account is deleted
  details       jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_staff();
  return query
  select a.id, a.created_at, actor.email::text, a.action, a.target_id, target.email::text, a.details
  from public.audit_log a
  left join auth.users actor on actor.id = a.actor_id
  left join auth.users target on target.id = a.target_id
  order by a.created_at desc
  limit least(greatest(coalesce(max_rows, 200), 1), 500);
end;
$$;

-------------------------------------------------------------------------------
-- Privileges. Supabase grants new functions to anon by default: undo that.
-------------------------------------------------------------------------------
revoke execute on function public.assert_staff() from public, anon, authenticated;
revoke execute on function public.admin_metrics(), public.admin_list_users(), public.admin_audit_log(int)
  from public, anon;
grant execute on function public.admin_metrics(), public.admin_list_users(), public.admin_audit_log(int)
  to authenticated;
