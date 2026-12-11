-- Glowtime / Glowlog — Phase 1 schema
-- Privacy model (see docs/SYSTEM_DESIGN.md §6):
--   * every user-owned row is readable/writable only by its owner (RLS)
--   * photos live in a PRIVATE bucket under {user_id}/..., owner-only policies
--   * photos and notes are end-to-end encrypted in the browser; the server only stores ciphertext
--   * staff (role 'admin', which also covers developer duties for now) get aggregate
--     functions only — never SELECT on content tables, never storage access

-------------------------------------------------------------------------------
-- Profiles
-------------------------------------------------------------------------------
create table public.profiles (
  id             uuid primary key references auth.users (id) on delete cascade,
  display_name   text not null default '' check (char_length(display_name) <= 60),
  timezone       text not null default 'UTC' check (char_length(timezone) <= 64),
  unlock_day     int  not null default 15 check (unlock_day in (7, 15, 30)),
  reminder_time  time,                          -- local time; null = no reminder email
  onboarded_at   timestamptz,                   -- set once name + photo key are set up
  status         text not null default 'active' check (status in ('active', 'disabled')),
  created_at     timestamptz not null default now()
);

-- Create a profile automatically for every new auth user.
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    left(coalesce(
      new.raw_user_meta_data ->> 'display_name',
      new.raw_user_meta_data ->> 'full_name',
      new.raw_user_meta_data ->> 'name',
      ''
    ), 60)
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-------------------------------------------------------------------------------
-- Staff roles. No row = regular user. Only the service role can write here.
-- 'admin' covers both admin and developer duties for now.
-------------------------------------------------------------------------------
create table public.user_roles (
  user_id  uuid not null references public.profiles (id) on delete cascade,
  role     text not null check (role in ('admin')),
  primary key (user_id, role)
);

create function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.user_roles
    where user_id = (select auth.uid()) and role = 'admin'
  );
$$;

-------------------------------------------------------------------------------
-- Routine
-------------------------------------------------------------------------------
create table public.routine_items (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  period      text not null check (period in ('morning', 'evening')),
  name        text not null check (char_length(name) between 1 and 80),
  position    int  not null default 0,
  archived_at timestamptz,
  created_at  timestamptz not null default now(),
  unique (id, user_id)
);
create index routine_items_user_idx on public.routine_items (user_id, period, position);

-------------------------------------------------------------------------------
-- Daily entries (one per user per local calendar day)
-------------------------------------------------------------------------------
create table public.daily_entries (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  entry_date  date not null,
  note_enc    bytea check (octet_length(note_enc) <= 8192),  -- encrypted in the browser
  note_iv     bytea check (octet_length(note_iv) = 12),
  created_at  timestamptz not null default now(),
  unique (user_id, entry_date),
  unique (id, user_id),
  check ((note_enc is null) = (note_iv is null))
);

-- user_id is repeated so RLS is a simple equality, and the composite foreign keys
-- stop anyone attaching a check to another user's entry or routine item
-- (foreign-key checks bypass RLS, so this matters).
create table public.routine_checks (
  entry_id         uuid not null,
  routine_item_id  uuid not null,
  user_id          uuid not null references public.profiles (id) on delete cascade,
  checked_at       timestamptz not null default now(),
  primary key (entry_id, routine_item_id),
  foreign key (entry_id, user_id) references public.daily_entries (id, user_id) on delete cascade,
  foreign key (routine_item_id, user_id) references public.routine_items (id, user_id) on delete cascade
);

-------------------------------------------------------------------------------
-- Photos (metadata only; the bytes are ciphertext in storage)
-------------------------------------------------------------------------------
create table public.photos (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  entry_id      uuid not null,
  storage_path  text not null,
  thumb_path    text not null,
  iv            bytea not null check (octet_length(iv) = 12),
  thumb_iv      bytea not null check (octet_length(thumb_iv) = 12),
  key_version   int  not null,
  source        text not null check (source in ('camera', 'upload')),
  width         int,
  height        int,
  created_at    timestamptz not null default now(),
  unique (entry_id),
  foreign key (entry_id, user_id) references public.daily_entries (id, user_id) on delete cascade,
  -- objects must sit in the owner's folder
  check (split_part(storage_path, '/', 1) = user_id::text),
  check (split_part(thumb_path, '/', 1) = user_id::text)
);
create index photos_user_idx on public.photos (user_id);

-------------------------------------------------------------------------------
-- Wrapped photo keys (see §6.1). The server never sees the unwrapped key.
-------------------------------------------------------------------------------
create table public.user_keys (
  user_id              uuid not null references public.profiles (id) on delete cascade,
  key_version          int  not null default 1,
  wrapped_by_passcode  bytea not null check (octet_length(wrapped_by_passcode) between 28 and 128),
  passcode_salt        bytea not null check (octet_length(passcode_salt) = 16),
  wrapped_by_recovery  bytea not null check (octet_length(wrapped_by_recovery) between 28 and 128),
  recovery_salt        bytea not null check (octet_length(recovery_salt) = 16),
  kdf_params           jsonb not null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  primary key (user_id, key_version)
);

-------------------------------------------------------------------------------
-- Staff audit log + feature flags (written by server code / service role)
-------------------------------------------------------------------------------
create table public.audit_log (
  id          bigint generated always as identity primary key,
  actor_id    uuid,
  action      text not null,
  target_id   uuid,
  details     jsonb not null default '{}',
  created_at  timestamptz not null default now()
);

create table public.feature_flags (
  key         text primary key,
  enabled     boolean not null default false,
  updated_by  uuid,
  updated_at  timestamptz not null default now()
);

-------------------------------------------------------------------------------
-- Privileges: start from nothing, then grant exactly what the app needs.
-------------------------------------------------------------------------------
revoke all on public.profiles, public.user_roles, public.routine_items, public.daily_entries,
              public.routine_checks, public.photos, public.user_keys, public.audit_log,
              public.feature_flags
  from anon, authenticated;

-- Users may edit only these profile columns (not status, not id).
grant select on public.profiles to authenticated;
grant update (display_name, timezone, unlock_day, reminder_time, onboarded_at)
  on public.profiles to authenticated;

grant select on public.user_roles to authenticated;   -- own row only (RLS), for UI
grant select, insert, update, delete on public.routine_items  to authenticated;
grant select, insert, update, delete on public.daily_entries  to authenticated;
grant select, insert, delete         on public.routine_checks to authenticated;
grant select, insert, update, delete on public.photos         to authenticated;
grant select, insert, update, delete on public.user_keys      to authenticated;
grant select on public.feature_flags to authenticated;
-- audit_log: no access for anon/authenticated at all.

-------------------------------------------------------------------------------
-- Row Level Security: owner-only. No admin bypass on content tables.
-------------------------------------------------------------------------------
alter table public.profiles       enable row level security;
alter table public.user_roles     enable row level security;
alter table public.routine_items  enable row level security;
alter table public.daily_entries  enable row level security;
alter table public.routine_checks enable row level security;
alter table public.photos         enable row level security;
alter table public.user_keys      enable row level security;
alter table public.audit_log      enable row level security;
alter table public.feature_flags  enable row level security;

create policy "own profile: read"   on public.profiles for select to authenticated
  using ((select auth.uid()) = id);
create policy "own profile: update" on public.profiles for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

create policy "own roles: read" on public.user_roles for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "own rows" on public.routine_items  for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own rows" on public.daily_entries  for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own rows" on public.routine_checks for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own rows" on public.photos         for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own rows" on public.user_keys      for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create policy "flags: read" on public.feature_flags for select to authenticated using (true);
-- audit_log: RLS on, no policies → only the service role can read/write.

-------------------------------------------------------------------------------
-- Storage: private bucket, owner-only folder access.
-------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('face-photos', 'face-photos', false, 5242880, array['application/octet-stream'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy "face-photos: owner read" on storage.objects for select to authenticated
  using (bucket_id = 'face-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "face-photos: owner insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'face-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "face-photos: owner update" on storage.objects for update to authenticated
  using (bucket_id = 'face-photos' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'face-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "face-photos: owner delete" on storage.objects for delete to authenticated
  using (bucket_id = 'face-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

-------------------------------------------------------------------------------
-- Staff functions: aggregates and account metadata only. Never content.
-------------------------------------------------------------------------------
create function public.admin_metrics()
returns table (
  total_users     bigint,
  onboarded_users bigint,
  new_users_7d    bigint,
  photos_total    bigint,
  photos_today    bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select
    (select count(*) from public.profiles),
    (select count(*) from public.profiles where onboarded_at is not null),
    (select count(*) from public.profiles where created_at > now() - interval '7 days'),
    (select count(*) from public.photos),
    (select count(*) from public.photos where created_at > date_trunc('day', now()));
end;
$$;

create function public.admin_list_users()
returns table (
  id              uuid,
  email           text,
  display_name    text,
  status          text,
  created_at      timestamptz,
  last_sign_in_at timestamptz,
  photo_count     bigint,
  is_admin        boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select
    p.id,
    u.email::text,
    p.display_name,
    p.status,
    p.created_at,
    u.last_sign_in_at,
    (select count(*) from public.photos ph where ph.user_id = p.id),
    exists (select 1 from public.user_roles r where r.user_id = p.id and r.role = 'admin')
  from public.profiles p
  join auth.users u on u.id = p.id
  order by p.created_at desc;
end;
$$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.is_admin(), public.admin_metrics(), public.admin_list_users()
  from public, anon;
grant execute on function public.is_admin(), public.admin_metrics(), public.admin_list_users()
  to authenticated;
