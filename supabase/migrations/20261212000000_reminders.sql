-- Glowtime / Glowlog — daily reminder emails
-- Run this AFTER 20261211000000_admin.sql (Supabase → SQL Editor → paste → Run).
--
-- Every 15 minutes a scheduled job calls /api/cron/reminders (see
-- supabase/cron/reminders.sql). That route calls claim_due_reminders() with the
-- service role and emails each person it returns. Reminders contain no photo
-- or note content.

-- The local date we last emailed this person. Users can't write it (it isn't in
-- their column grant), so it only changes through the functions below.
alter table public.profiles add column last_reminder_on date;

-- Who is due right now: reminders on, account active and set up, their local
-- time has reached their reminder time, no photo yet for their local today, and
-- not already reminded today. Claims them in the same statement (sets
-- last_reminder_on) so two overlapping runs can't email anyone twice.
create function public.claim_due_reminders(max_rows int default 100)
returns table (
  user_id       uuid,
  email         text,
  display_name  text,
  local_date    date,
  first_day     date,     -- date of their first photo; null if none yet
  unlock_day    int
)
language sql
volatile
security definer
set search_path = ''
as $$
  with due as (
    select p.id, (now() at time zone p.timezone)::date as local_date
    from public.profiles p
    join auth.users u on u.id = p.id
    -- skip unknown timezone names instead of failing the whole run
    join pg_catalog.pg_timezone_names tz on tz.name = p.timezone
    where p.reminder_time is not null
      and p.status = 'active'
      and p.onboarded_at is not null
      and u.email is not null
      and (u.banned_until is null or u.banned_until < now())
      and (now() at time zone p.timezone)::time >= p.reminder_time
      and p.last_reminder_on is distinct from (now() at time zone p.timezone)::date
      and not exists (
        select 1
        from public.photos ph
        join public.daily_entries e on e.id = ph.entry_id
        where ph.user_id = p.id and e.entry_date = (now() at time zone p.timezone)::date
      )
    order by p.reminder_time, p.id
    limit least(greatest(coalesce(max_rows, 100), 1), 500)
    for update of p skip locked
  ),
  claimed as (
    update public.profiles p
    set last_reminder_on = due.local_date
    from due
    where p.id = due.id
    returning p.id, p.display_name, p.unlock_day, due.local_date
  )
  select
    c.id,
    u.email::text,
    c.display_name,
    c.local_date,
    (select min(e.entry_date)
       from public.photos ph
       join public.daily_entries e on e.id = ph.entry_id
      where ph.user_id = c.id),
    c.unlock_day
  from claimed c
  join auth.users u on u.id = c.id;
$$;

-- If sending fails, un-claim so the next run tries again.
create function public.release_reminder(target uuid, claimed_on date)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.profiles
  set last_reminder_on = null
  where id = target and last_reminder_on = claimed_on;
$$;

revoke execute on function public.claim_due_reminders(int), public.release_reminder(uuid, date)
  from public, anon, authenticated;
grant execute on function public.claim_due_reminders(int), public.release_reminder(uuid, date)
  to service_role;
