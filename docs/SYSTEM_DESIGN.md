# Glowtime — System Design

> Status: **v3** (2026-12-10). Decisions are in §13. **Phase 1 is built**: schema, privacy rules, sign-in, onboarding, photo key setup/unlock/recovery, settings.

## 1. What we're building

Glowtime (the screens call it **Glowlog**) is a private skin journal. Each day a user:

1. takes a face photo (camera or upload),
2. ticks off their own morning/evening routine,
3. optionally writes a short note ("less redness on cheeks…").

After the user's chosen journey length (**7, 15 or 30 days**, default 15) the **Before & After** view unlocks: day 1 next to the latest day, with a drag slider and a day-by-day scrubber. As soon as **two photos** exist, the user can put any two days side by side.

The UI in the Lovable prototype is the target look. We are rebuilding it as our own codebase with **no Lovable dependency** (no "Continue with Lovable" login, no Lovable hosting, SDK or branding).

### Non-goals (v1)
- No AI skin analysis or diagnosis.
- No social features, sharing, or public profiles.
- No native mobile app. The web app is mobile-first and installable as a PWA.

---

## 2. Roles and what each can access

| Capability | User | Admin | Developer (same role as Admin for now) |
|---|:-:|:-:|:-:|
| Own photos, notes, routine | ✅ | — | — |
| **Anyone else's photos** | ❌ | ❌ | ❌ |
| Other users' notes / routine text | ❌ | ❌ | ❌ |
| User list (name, email, signup date, last active, photo *count*) | ❌ | ✅ | ❌ |
| Disable / re-enable an account, trigger password reset (reset: Phase 6) | ❌ | ✅ | ❌ |
| Delete an account (with all data) on request | own only | ✅ (audited) | ❌ |
| Aggregate metrics (signups, DAU, day-15 completion rate) | ❌ | ✅ | ✅ |
| System health, error logs, background jobs | ❌ | ❌ | ✅ |
| Feature flags, config | ❌ | read | ✅ |
| Production database / storage console | ❌ | ❌ | ❌ by default. Break-glass only, audited |

**Core privacy rule: nobody except the owner can ever view a user's face photos.** Admins see metadata such as "42 photos", never the images. This is enforced in three places: the database, the storage layer, and **end-to-end encryption**, so even someone with full server access sees only scrambled bytes (see §6).

**For now admin and developer are the same role**: one `admin` role gets both `/admin` and `/dev`. Roles live in the `user_roles` table (no row = regular user). A separate `developer` role can be added later by widening the role check.

---

## 3. Architecture

### 3.1 Stack (recommended)

| Layer | Choice | Why |
|---|---|---|
| Frontend + server | **Next.js 15 (App Router, TypeScript)** | One codebase for the UI, server actions and API routes |
| Styling | Tailwind CSS + shadcn/ui | Matches the warm, rounded prototype look quickly |
| Auth | **Supabase Auth** (email + password, Google OAuth) | Email verification, password reset, MFA built in |
| Database | **Supabase Postgres** with Row Level Security | Privacy rules enforced at the data layer |
| Photo storage | **Supabase Storage, private bucket** | No public URLs; owner-only access policies on objects |
| Image processing | **In the browser** (canvas + Web Crypto) | Photos must be resized, stripped of EXIF and encrypted *before* they leave the device (E2E) |
| Hosting | Vercel (app) + Supabase (data) | Free tiers are enough to start |
| Errors / monitoring | Sentry | Feeds the developer console |
| Email | Gmail SMTP for now (free), Resend later | Daily reminder (app); verification and reset still use Supabase's built-in sender |

Everything here is standard Postgres + S3-compatible storage. If we later want to leave Supabase, the move is to self-hosted Postgres plus S3 with the same schema and policies, and NextAuth or Auth.js for auth.

**Alternatives considered:**

| Option | Verdict |
|---|---|
| Firebase (Auth + Firestore + Storage) | Good, but a document database fits our relational data (days → checks → routine items) worse, and its security rules are harder to test than SQL policies |
| Convex + Clerk | Pleasant to develop with, but more vendors and more lock-in, for no privacy gain |
| PocketBase (self-hosted) | Very simple, but you run and back up the server yourself |
| AWS (Cognito + RDS + S3) | Most control, but the most setup and ops work for a small team |

**Decision: Next.js + Supabase.** It is the best fit for a small team building a privacy-first app.

### 3.2 Component diagram

```
                ┌──────────────────────────────────────────────┐
                │                 Browser / PWA                 │
                │  /today  /progress  /routine  /settings       │
                │  /admin/*  (admin only)  /dev/* (developer)   │
                │  Camera: getUserMedia + face-oval guide       │
                │  Crypto: resize → strip EXIF → AES-GCM encrypt│
                └───────────────┬──────────────────────────────┘
                                │ HTTPS (session cookie / JWT)
                ┌───────────────▼──────────────────────────────┐
                │          Next.js on Vercel                    │
                │  • Middleware: auth + role gate per route     │
                │  • Server actions / API routes                │
                │  • Signed upload/download URLs (owner only)   │
                │  • Never sees decrypted photos or photo key   │
                └──────┬───────────────┬───────────────┬────────┘
                       │               │               │
           ┌───────────▼───┐   ┌───────▼────────┐  ┌───▼─────────┐
           │ Supabase Auth │   │ Postgres + RLS │  │ Storage     │
           │ email, Google │   │ profiles,      │  │ bucket:     │
           │ MFA (staff)   │   │ entries, ...   │  │ face-photos │
           └───────────────┘   │ audit_log      │  │ (PRIVATE)   │
                               └────────────────┘  └─────────────┘
                       │
           ┌───────────▼───────────┐   ┌─────────────────┐
           │ Cron (Vercel / pg_cron)│   │ Sentry, logs    │
           │ reminders, cleanup     │   │ → /dev console  │
           └───────────────────────┘   └─────────────────┘
```

---

## 4. Data model

All tables have RLS **enabled**. `auth.users` is managed by Supabase Auth. The exact SQL is in `supabase/migrations/`.

```sql
-- One row per account
profiles (
  id               uuid PK  REFERENCES auth.users ON DELETE CASCADE,
  display_name     text NOT NULL,
  timezone         text NOT NULL DEFAULT 'UTC',   -- decides what "today" means
  unlock_day       int  NOT NULL DEFAULT 15 CHECK (unlock_day IN (7,15,30)),
  reminder_time    time,                           -- local time; NULL = no reminder email
  status           text NOT NULL DEFAULT 'active', -- active | disabled
  created_at       timestamptz DEFAULT now(),
  last_active_at   timestamptz
)

user_roles (
  user_id  uuid REFERENCES profiles ON DELETE CASCADE,
  role     text CHECK (role IN ('admin')),   -- admin also covers developer duties for now
  PRIMARY KEY (user_id, role)
)   -- no row = regular user. Only service role can write here.

-- The user's own routine
routine_items (
  id          uuid PK,
  user_id     uuid REFERENCES profiles ON DELETE CASCADE,
  period      text CHECK (period IN ('morning','evening')),
  name        text NOT NULL,          -- "Centella Serum"
  position    int  NOT NULL,          -- order of application
  archived_at timestamptz             -- soft delete keeps history intact
)

-- One row per user per calendar day (in the user's timezone)
daily_entries (
  id          uuid PK,
  user_id     uuid REFERENCES profiles ON DELETE CASCADE,
  entry_date  date NOT NULL,
  note_enc    bytea,                  -- "How's your skin today?", encrypted in the browser
  note_iv     bytea,
  created_at  timestamptz DEFAULT now(),
  UNIQUE (user_id, entry_date)
)

routine_checks (
  entry_id         uuid,             -- FK (entry_id, user_id) → daily_entries
  routine_item_id  uuid,             -- FK (routine_item_id, user_id) → routine_items
  user_id          uuid,             -- repeated so RLS is simple; the composite FKs stop
                                     -- anyone attaching a check to someone else's entry
  checked_at       timestamptz DEFAULT now(),
  PRIMARY KEY (entry_id, routine_item_id)
)

photos (
  id            uuid PK,
  user_id       uuid REFERENCES profiles ON DELETE CASCADE,
  entry_id      uuid REFERENCES daily_entries ON DELETE CASCADE,
  storage_path  text NOT NULL,        -- {user_id}/{photo_id}.bin  (ciphertext; no date in the name)
  thumb_path    text NOT NULL,        -- {user_id}/{photo_id}.thumb.bin
  iv            bytea NOT NULL,       -- AES-GCM nonce for the full image
  thumb_iv      bytea NOT NULL,
  key_version   int  NOT NULL,        -- which photo key encrypted it
  source        text CHECK (source IN ('camera','upload')),
  width int, height int,
  created_at    timestamptz DEFAULT now(),
  UNIQUE (entry_id)                   -- one photo per day; "Retake" replaces it
)

-- The user's photo key, wrapped (encrypted) so the server can't read it. See §6.1
user_keys (
  user_id             uuid REFERENCES profiles ON DELETE CASCADE,
  key_version         int  NOT NULL,
  wrapped_by_passcode bytea NOT NULL,  -- photo key encrypted with a key derived from the photo passcode
  passcode_salt       bytea NOT NULL,
  wrapped_by_recovery bytea NOT NULL,  -- same photo key encrypted with a key derived from the recovery code
  recovery_salt       bytea NOT NULL,
  kdf_params          jsonb NOT NULL,  -- algorithm + iterations, so we can strengthen later
  created_at          timestamptz DEFAULT now(),
  PRIMARY KEY (user_id, key_version)
)

-- Staff actions, append-only
audit_log (
  id           bigserial PK,
  actor_id     uuid,                  -- who did it
  action       text,                  -- 'user.disable', 'user.delete', 'flag.update', ...
  target_id    uuid,
  details      jsonb,
  created_at   timestamptz DEFAULT now()
)

feature_flags (
  key        text PK,
  enabled    boolean,
  updated_by uuid,
  updated_at timestamptz
)
```

**Derived values (computed, not stored):**
- **Journey start** = the earliest date with a photo (computed, not stored, so deleting a photo can't leave it wrong).
- **Day number** = `entry_date − journey start + 1`.
- **Streak** = consecutive `entry_date`s with a photo, ending today or yesterday.
- **Before & After unlocked** = the user has a photo on day ≥ `unlock_day` (7, 15 or 30, chosen at onboarding and changeable in Settings. Changing it only moves the unlock point; no photos are touched).
- **Compare two days unlocked** = photo count ≥ 2.

Admin metrics come from a `SECURITY DEFINER` SQL function that returns **counts only** (users, photos per user, entries per day), so admins never get SELECT on the raw tables.

---

## 5. Key flows

### 5.1 Sign up / sign in
1. Email + password (verification email required) or Google OAuth.
2. On first sign-in, a DB trigger creates `profiles`. Onboarding then asks for:
   - display name, and timezone (detected automatically);
   - journey length: **7 / 15 / 30 days**;
   - **photo passcode setup**: the user sets a passcode, and is shown a recovery code once that they must save (§6.1);
   - optional daily reminder email time.
3. Admins **must enable MFA (TOTP)**. `/admin` and `/dev` are blocked until the session is `aal2`. The database enforces this too: every staff function calls `assert_staff()`, which requires the admin role **and** the JWT claim `aal = 'aal2'` (built in Phase 4).

### 5.2 Unlocking the photo key on a device
- On a new device or browser, after logging in, the user enters their **photo passcode** once. The browser derives a key from it, unwraps the photo key, and stores it in IndexedDB as a **non-extractable** CryptoKey. Scripts can use it but cannot read it out.
- "Remember on this device" keeps it until sign-out. On shared computers the user unticks this, and the key lives in memory only.
- Sign-out wipes the stored key.

### 5.3 Taking today's photo
```
Browser (signed in as the user)                              Supabase
  │ camera (face-oval guide + faint overlay of the last           │
  │ photo to line up) or file upload                              │
  │ centre-crop to 4:5 → resize 1024×1280 + 256×320 thumb         │
  │   → re-encode WebP (JPEG on older Safari): drops ALL EXIF     │
  │ AES-256-GCM encrypt both, random IVs                          │
  │── upsert daily_entries (user_id, entry_date) ────────────────▶│ RLS: own rows only
  │── upload {uid}/{random}.bin + .thumb.bin ────────────────────▶│ storage policy: own folder only
  │── upsert photos on entry_id (paths, IVs, key_version) ───────▶│ RLS + composite FK
  │── delete the replaced files (retake) ────────────────────────▶│
```
The browser talks to Supabase directly with the user's own session, so the storage policies and RLS from §6 decide every read and write; there is no app-server endpoint that could be misused to reach another user's folder. Storage and the database only ever receive encrypted bytes. File names are random and reveal nothing. Re-drawing the image on a canvas removes EXIF data such as GPS location before encryption. Every photo shares the same 4:5 frame, and the camera preview shows exactly that frame, so days line up when compared.

### 5.4 Viewing photos (progress page)
1. The browser asks for the photo list. It queries `photos` with the **user's own session** (RLS applies) and downloads the ciphertext through the owner-only storage policy.
2. The browser downloads the ciphertext, decrypts it with the photo key, and shows it through `URL.createObjectURL`. Decrypted images exist only in that tab's memory.
3. Thumbnails are decrypted first so the grid loads fast. Full images are decrypted on demand.

Progress features:
- **Every day so far**: thumbnail grid; tap two to compare.
- **Compare two days**: two date pickers, earlier day on the left (once 2 photos exist).
- **Before & After** (from the user's unlock day): day 1 vs. latest with a draggable slider.
- **Day-by-day bar** (from the unlock day): scrubber that flips through every photo in order, like a flipbook.

### 5.5 Export and account deletion
- **Export my data**: runs **in the browser**, because only the browser can decrypt. It downloads and decrypts every photo and note, then builds a ZIP locally.
- **Delete my account**: Settings → re-authenticate → server (service role) deletes every object under `face-photos/{uid}/`, then deletes `auth.users`, which cascades to all rows including `user_keys`. An audit entry is written with no personal content.

---

## 6. Privacy and security of user images

Defence in depth: each layer would protect the photos even if the one above it failed.

| # | Control | Detail |
|---|---|---|
| 1 | **Private bucket** | `face-photos` has `public = false`. There is no public URL for any photo. |
| 2 | **Owner-scoped paths** | Every object is stored under `{user_id}/…`. |
| 3 | **Storage RLS** | `storage.objects` policy: `bucket_id = 'face-photos' AND (storage.foldername(name))[1] = auth.uid()::text` for SELECT/INSERT/UPDATE/DELETE. No policy grants admins or developers access. |
| 4 | **Table RLS** | `photos`, `daily_entries`, `routine_*`: `user_id = auth.uid()` for all operations. |
| 5 | **No shareable links** | Photos are downloaded with the user's own session through owner-only storage policies; no public or signed URLs exist that could be forwarded. |
| 6 | **Service-role key stays on the server** | Used only for account deletion and cleanup jobs; never sent to the browser; stored in Vercel env vars. |
| 7 | **EXIF stripping** | Canvas re-encode in the browser removes GPS, device and timestamp metadata before encryption. |
| 8 | **End-to-end encryption** | Photos and notes are AES-256-GCM encrypted in the browser with a key only the user can unlock (§6.1). On top of that: provider encryption at rest, and HTTPS + HSTS in transit. |
| 9 | **No photos in logs** | Sentry and logs scrub request bodies; photo paths are never logged with emails. |
| 10 | **Staff MFA + audit** | Every admin action goes in `audit_log`. Production DB access is break-glass only and logged. |
| 11 | **Upload limits** | Ciphertext ≤ 5 MB per image (the server can't inspect encrypted content, so size and rate are the limits). Rate-limited to 20 uploads/user/day. |
| 12 | **Web hardening** | CSP, `X-Frame-Options: DENY`, SameSite cookies, CSRF protection via server actions. |

Example policies:

```sql
-- Tables
CREATE POLICY own_rows ON photos
  FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- Storage
CREATE POLICY own_photos ON storage.objects
  FOR ALL TO authenticated
  USING      (bucket_id = 'face-photos' AND (storage.foldername(name))[1] = auth.uid()::text)
  WITH CHECK (bucket_id = 'face-photos' AND (storage.foldername(name))[1] = auth.uid()::text);
```

### 6.1 End-to-end encryption and recovery (v1)

**Why login and photo key are separate.** Email login lets a user *get back into their account* with a password reset. It cannot give back the photo key: if it could, so could we (or anyone who took over the email account), and the encryption would protect nothing. Google sign-in users have no password at all. So photos are locked with a separate **photo passcode**, with a **recovery code** as the backup.

**Keys:**
```
photo key (random 256-bit AES key, made in the browser, never sent in plain form)
   ├── wrapped with KEK₁ = Argon2id(photo passcode, salt₁, 64 MiB, 3 passes)   → user_keys.wrapped_by_passcode
   └── wrapped with KEK₂ = Argon2id(recovery code,  salt₂, 64 MiB, 3 passes)   → user_keys.wrapped_by_recovery
```
- The **photo passcode** is at least 8 characters, not a repeated character, and not on a common-passcode list. A 6-digit PIN was dropped: anyone holding a copy of the database (including us) could try all million PINs offline. How well photos are protected from the operators depends on the passcode's strength.
- The **recovery code** is 24 random characters (e.g. `GLOW-7KQ2-…`), shown **once**, with Download / Copy / Print buttons and a "I've saved it" checkbox before continuing.
- The server stores only the *wrapped* keys and salts. Wrapped keys are useless without the passcode or recovery code.
- Argon2id (via the small `hash-wasm` library) is memory-hard, so guessing is expensive even on GPUs. `kdf_params` records the settings, so they can be strengthened later.
- We don't rate-limit fetching the wrapped key: anyone able to fetch it once (the account owner or the operators) can guess offline anyway, so the real protection is Argon2id plus a decent passcode.
- The unlocked key is kept on the device as a **non-extractable** Web Crypto key, in IndexedDB if "Remember on this device" is ticked, otherwise in memory only. Sign-out wipes it.

**What happens when someone forgets something:**

| Forgot | Result |
|---|---|
| Login password | Normal email reset. Photos are untouched; unlock with the passcode as usual. |
| Photo passcode | Enter the recovery code → set a new passcode (re-wraps the same photo key; no re-encryption needed). |
| Passcode **and** recovery code | Photos **cannot** be recovered by anyone, including us. The user can start a fresh journey (old encrypted files are deleted). The UI says this clearly at setup. |
| Lost access to the email account | Usual account support. Photos still need the passcode or recovery code. |

**Other key operations:**
- *Change passcode*: unlock → re-wrap with the new passcode. Instant.
- *New recovery code*: unlock → generate → re-wrap → show once.
- *Key rotation* (if a device is lost): generate a new photo key, re-encrypt all photos in the browser in the background, bump `key_version`.

**What staff can and cannot see under E2E:** admins and developers can see that a user has 42 photos and their total storage size. They cannot see the images, the notes, or the photo key, even with full database and storage access.

---

## 7. Interfaces

### 7.1 User app (matches the prototype)
| Route | Content |
|---|---|
| `/auth` | Welcome back · Continue with Google · email/password · forgot password · create account. **No Lovable button.** |
| `/onboarding` | Name → journey length → photo passcode + recovery code → reminder time |
| `/unlock` | Enter photo passcode on a new device, or "Use recovery code" |
| `/today` | Greeting + day N, streak pill, "X days until your before & after" bar (counts to the user's unlock day), Today's photo (Take/Retake/Upload), Today's routine checklist, "How's your skin today?" note |
| `/progress` | Before & After (locked until the unlock day), Compare two days, Every day so far grid |
| `/routine` | Morning / Evening lists: add, reorder (drag), delete |
| `/settings` | Name, timezone, journey length (7/15/30), reminder email time, change photo passcode, new recovery code, export data, delete account |

### 7.2 Admin panel `/admin` (role `admin` + MFA)
- **Dashboard**: total users, active this week, photos uploaded today, % of users who reach their unlock day.
- **Users**: searchable table with name, email, joined, last active, day count, photo count, status. Actions: disable/enable, delete account (typed confirmation: the account's email). Admin accounts and your own can't be changed from the panel. **Send password reset** moves to Phase 6: with Supabase's default email templates a reset link only works in the browser that asked for it, so a server-sent link would fail until custom templates (Resend) are in place. Users can still use *Forgot password* themselves.
- **How actions run**: server functions in `app/admin/actions.ts` re-check the caller (signed in, admin role, `aal2`) on every call, then use the service role: disable = Supabase Auth ban + `profiles.status`; delete = remove every file in `face-photos/{uid}/`, then delete the auth user (cascades to all rows). Each writes an `audit_log` row with no personal content.
- **Audit log**: who did what, when.
- **No photo viewer exists in the admin panel**, by design.

### 7.3 Developer console `/dev` (role `admin` + MFA, for now)
- **Health**: DB, storage, auth and email status; app version and commit SHA.
- **Errors**: recent Sentry issues (linked), failed uploads by error type.
- **Jobs**: cron runs (reminder emails, orphan-file cleanup) with last run, status and re-run button.
- **Feature flags**: toggle things like `before_after_slider`, `daily_reminder_email`.
- **Seed / test tools** (staging only): create a test user with N days of placeholder photos (encrypted with a known test passcode), to check the progress screens.
- **API reference**: list of internal endpoints and their schemas.

Developers work on real data only through aggregates. Local and staging environments use seeded fake users.

---

## 8. API surface (server actions / route handlers)

| Method & path | Who | Purpose |
|---|---|---|
| `GET  /api/today` | user | entry, routine with check state, day, streak, signed photo URL |
| *(browser → Supabase directly)* | user | photo upload, listing and download run under the user's own session; RLS and storage policies enforce ownership (§5.3) |
| `DELETE /api/photos/:id` | user | delete one photo |
| `GET  /api/photos?from&to` | user | list own photos with signed thumbnail URLs |
| `PUT  /api/entries/:date/note` | user | save note |
| `PUT  /api/entries/:date/checks/:itemId` | user | tick/untick a routine item |
| `GET/POST/PATCH/DELETE /api/routine` | user | manage routine items |
| `user_keys` table (direct, RLS) | user | fetch / replace wrapped photo keys |
| `DELETE /api/me` | user | delete account (export happens in the browser) |
| `GET  /api/admin/metrics` · `/users` | admin | aggregates and user metadata |
| `POST /api/admin/users/:id/{disable,enable,reset,delete}` | admin | account actions (audited) |
| `GET  /api/dev/health` · `/jobs` · `PATCH /api/dev/flags/:key` | admin | ops |

Every handler: (1) checks the session, (2) checks the role for `/admin` and `/dev`, (3) uses the **user-scoped** Supabase client so RLS applies. Only admin account actions (disable, enable, delete, after the caller is verified as an admin at `aal2`) and cleanup jobs use the service role.

---

## 9. Background jobs
- **Daily reminder email** (opt-in, the only reminder channel for now): sent at the user's chosen local time if no photo has been taken yet. Contains no photo or note content.
  - **Schedule:** Supabase Cron (`pg_cron` + `pg_net`, free) POSTs `/api/cron/reminders` every 15 minutes with `Authorization: Bearer CRON_SECRET` (secret kept in Supabase Vault). Vercel Hobby cron only allows daily jobs, so it isn't used.
  - **Who's due:** `claim_due_reminders()` (service role only) picks users with reminders on, active, set up, local time ≥ reminder time, no photo for their local today, and `last_reminder_on` ≠ their local today, and marks them in the same statement (`FOR UPDATE SKIP LOCKED`), so overlapping runs can't double-send. A failed send is un-claimed and retried next run.
  - **Sending:** SMTP via nodemailer. Free now with a Gmail app password (~500/day); switching to Resend needs only new `SMTP_*` settings (and a verified domain).
  - **Link:** `/today?capture=1` opens the camera. It does not sign anyone in; sign-in and unlock keep the link and return to it.
  - **Unsubscribe:** HMAC-signed one-click link (`/api/reminders/unsubscribe`), plus `List-Unsubscribe` / `List-Unsubscribe-Post` headers. Opening the link shows a button; only the POST turns reminders off, so mail scanners can't do it by accident.
- **Orphan cleanup** (nightly): delete storage objects with no matching `photos` row, such as an upload that failed halfway.
- **Metrics rollup** (nightly): store daily counts so the admin dashboard loads fast.

---

## 10. Project structure

```
glowtime/
├─ app/
│  ├─ (auth)/auth/            sign in / sign up / reset
│  ├─ (app)/today/ progress/ routine/ settings/
│  ├─ admin/                  admin panel (role-gated)
│  ├─ dev/                    developer console (role-gated)
│  └─ api/                    route handlers
├─ components/                ui/, camera/, compare-slider/, ...
├─ lib/
│  ├─ supabase/               server.ts (user client), admin.ts (service role, server-only)
│  ├─ crypto/                 keys.ts (generate/wrap/unwrap), encrypt.ts (AES-GCM), keystore.ts (IndexedDB)
│  ├─ photos/                 process.ts (canvas resize + EXIF strip), upload.ts, decrypt-view.ts
│  ├─ journey.ts              day number, streak, unlock logic (unit-tested)
│  └─ auth/roles.ts
├─ supabase/
│  ├─ migrations/             schema + RLS policies (version-controlled)
│  └─ seed.sql                fake users for local/staging
├─ middleware.ts              auth + role gate
├─ tests/                     unit (journey logic), RLS tests, Playwright e2e
└─ docs/SYSTEM_DESIGN.md
```

## 11. Environments and delivery
- **local** (Supabase CLI in Docker) → **staging** → **production**, each a separate Supabase project with separate keys.
- GitHub Actions on every PR: lint, typecheck, unit tests, **RLS tests** (prove user A cannot read user B's photos and admins cannot read any), crypto round-trip tests (encrypt → upload → decrypt, passcode change, recovery code), Playwright e2e on the preview deploy.
- Migrations applied by CI. No hand edits in the production dashboard.

## 12. Build phases

| Phase | Scope |
|---|---|
| **1. Foundation** | Next.js app, Supabase project, schema + RLS + storage policies, auth (email + Google), onboarding, **photo key setup / unlock / recovery**, RLS + crypto tests |
| **2. Daily loop** | `/routine`, `/today` (camera, in-browser encrypt + upload, checklist, encrypted note), streak and day logic |
| **3. Progress** | Timeline grid, compare two days, before/after slider, day-by-day scrubber, 7/15/30 unlock |
| **4. Admin** | Role gating + MFA, metrics, user management, audit log |
| **5. Developer console** | Health, jobs, flags, seed tools, Sentry |
| **6. Polish** | PWA install, reminder emails, in-browser export, account deletion, key rotation, accessibility pass |

## 13. Decisions

| # | Question | Decision |
|---|---|---|
| 1 | Stack | **Next.js + Supabase** (alternatives in §3.1) |
| 2 | Can admins see photos? | **Never.** Enforced by RLS, storage policies and E2E encryption |
| 3 | Developer interface | **Internal ops panel** (`/dev`), not a public API. **Admin and developer are one role for now** |
| 4 | Unlock day | **User chooses 7 / 15 / 30**, default 15, changeable in Settings |
| 5 | Reminders | **Email only** for now |
| 6 | End-to-end encryption | **Yes, in v1**: separate photo passcode (8+ chars, Argon2id) + one-time recovery code (§6.1) |
