# Glowtime (Glowlog)

This website is a skin routine tracker which helps users to track the progress of their skincare journey.

Users take a face photo every day, tick off their own routine, and after their chosen journey length
(7, 15 or 30 days) see a before & after. **Photos and notes are end-to-end encrypted in the browser**,
so nobody else can see them: not other users, not admins, and not whoever runs the servers.

Full design: [docs/SYSTEM_DESIGN.md](docs/SYSTEM_DESIGN.md)

## Status

| Phase | Scope | State |
|---|---|---|
| 1. Foundation | Schema + privacy rules, sign-in (email, Google), onboarding, photo passcode + recovery code, settings | ✅ built |
| 2. Daily loop | Routine editor, today's photo (camera, encrypt, upload), checklist, notes, streak | ✅ built |
| 3. Progress | Timeline, compare two days, before & after slider, day-by-day scrubber | ✅ built |
| 4. Admin | Two-step login (TOTP), metrics, user list, disable/enable/delete accounts, audit log | ✅ built |
| 5. Developer console | Health, jobs, flags, seed tools | next |
| 6. Polish | Reminder emails (Resend), admin "send password reset", export, delete my account | |

## Stack

Next.js 16 (App Router) · Supabase (Postgres + RLS, Auth, Storage) · Tailwind CSS · Web Crypto + Argon2id (`hash-wasm`) · Vitest

## Set up (all on free tiers)

### 1. Create a Supabase project
Go to [supabase.com](https://supabase.com), create a free project, and wait for it to finish starting.

### 2. Create the database
In the Supabase dashboard open **SQL Editor**, run each file in
[`supabase/migrations/`](supabase/migrations/) **in order** (paste the whole file, click **Run**):
1. [`20261210000000_init.sql`](supabase/migrations/20261210000000_init.sql): tables, privacy rules, photo storage
2. [`20261211000000_admin.sql`](supabase/migrations/20261211000000_admin.sql): admin panel functions (needs two-step login)

(Or with the CLI: `npx supabase init`, then `npx supabase link --project-ref <your-ref>` and `npx supabase db push`.)

### 3. Configure sign-in
In **Authentication → URL Configuration**:
- **Site URL**: `http://localhost:3000` (your real domain later)
- **Redirect URLs**: add `http://localhost:3000/**`

**Google sign-in (optional):** create an OAuth client in Google Cloud Console (type "Web application") with the
authorised redirect URI `https://<your-ref>.supabase.co/auth/v1/callback`. Then paste its client ID and secret
into **Authentication → Sign In / Providers → Google**.

The default email templates work as they are, as long as the link is opened in the **same browser** that
signed up or asked for the reset. To make links work on any device, edit the templates in
**Authentication → Emails**. Supabase only allows this once custom SMTP is set up (e.g. Resend, Phase 6):
- *Confirm signup*: link to `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=email&next=/onboarding`
- *Reset password*: link to `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=recovery&next=/auth/reset`

### 4. Environment variables
```bash
cp .env.example .env.local
```
Fill in `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` from **Project Settings → API Keys**.
Never put the **secret** key in a `NEXT_PUBLIC_` variable.

For the admin panel's account actions (disable, enable, delete), also set `SUPABASE_SECRET_KEY` to the
**secret** key (`sb_secret_…`). It is read only by server code. On Vercel, add it under **Settings →
Environment Variables** (tick *Sensitive*), then redeploy. Without it, the admin panel still shows counts,
users and the audit log; the action buttons are switched off.

### 5. Run it
```bash
npm install
npm run dev
```
Open http://localhost:3000, create an account, and go through onboarding.

### 6. Make yourself admin (admin and developer are one role for now)
In the SQL Editor:
```sql
insert into public.user_roles (user_id, role)
select id, 'admin' from auth.users where email = 'you@example.com';
```
Admins get aggregate numbers and account details only. **There is no way to view anyone's photos.**

Then open **/admin** (an **Admin** button appears in the header). The first time, it asks you to set up
**two-step login** with an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password, Authy…);
after that it asks for a 6-digit code each new session. Finishing setup signs your other devices out once.
If you lose the authenticator, remove the factor in Supabase → **Authentication → Users → you → MFA factors**.

The admin panel has: **Overview** (counts), **Users** (name, email, joined, last photo, journey day, photo count,
status; disable / re-enable / delete with typed confirmation), and **Audit log** (every admin action).
Admin accounts and your own can't be changed from the panel.

## Tests

```bash
npm test            # crypto, keystore and journey logic (no setup needed)
npm run typecheck
npm run lint
npm run test:rls    # privacy tests against a real database (see below)
```

`test:rls` creates throwaway users and proves at the database level that users can't see each other's rows or
files, admins can't see anyone's content, and users can't make themselves admin. Run it against a **separate
free Supabase test project** with the migration applied, never production. Set `SUPABASE_TEST_URL`,
`SUPABASE_TEST_PUBLISHABLE_KEY` and `SUPABASE_TEST_SECRET_KEY` in `.env.local`. It is skipped if they're not set.

## Project layout

```
app/
  auth/            sign in / sign up, forgot + reset password, OAuth/email callback
  onboarding/      name, journey length, timezone, photo passcode, recovery code
  unlock/          enter passcode on a new device, recovery code, start over
  (app)/           signed-in shell + Today, Progress, My routine, Settings
  admin/           admin panel: two-step gate, overview, users, audit log; actions.ts (server, audited)
lib/
  crypto/          key wrapping (Argon2id + AES-GCM), encryption, on-device keystore
  supabase/        browser + server clients; admin.ts = service role (server-only)
  data.ts          profile and key queries (run as the user, so RLS applies)
  journey.ts       day number, streak, unlock rules
proxy.ts           session refresh + sign-in redirects
supabase/migrations/  schema, RLS and storage policies
tests/             unit tests + RLS privacy tests
```
