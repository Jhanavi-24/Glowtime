// Privacy tests against a real Supabase project (use a separate TEST project,
// never production). They prove the database itself, not just the UI, keeps
// each user's data private, including from admins.
//
// Run with:
//   SUPABASE_TEST_URL=... SUPABASE_TEST_PUBLISHABLE_KEY=... SUPABASE_TEST_SECRET_KEY=... npm run test:rls

import { createHmac } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { toPgBytea } from "@/lib/crypto/bytes";

const URL = process.env.SUPABASE_TEST_URL;
const PUBLISHABLE = process.env.SUPABASE_TEST_PUBLISHABLE_KEY;
const SECRET = process.env.SUPABASE_TEST_SECRET_KEY;
const configured = Boolean(URL && PUBLISHABLE && SECRET);

const BUCKET = "face-photos";
const PASSWORD = "rls-test-password-123";
const run = Date.now().toString(36);

type TestUser = { id: string; sb: SupabaseClient };

const bytes = (n: number, fill = 1) => toPgBytea(new Uint8Array(n).fill(fill));

/** RFC 6238 code for a base32 secret, as an authenticator app would show it. */
function totp(secret: string, at = Date.now()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of secret.replace(/=+$/, "").toUpperCase()) bits += alphabet.indexOf(ch).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30000)));
  const mac = createHmac("sha1", key).update(counter).digest();
  const offset = mac[mac.length - 1] & 0xf;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

describe.skipIf(!configured)("row level security", () => {
  let service: SupabaseClient;
  let alice: TestUser;
  let bob: TestUser;
  let admin: TestUser;
  let aliceEntryId: string;
  let alicePhotoPath: string;

  async function makeUser(name: string): Promise<TestUser> {
    const email = `rls-${name}-${run}@example.test`;
    const { data, error } = await service.auth.admin.createUser({
      email,
      password: PASSWORD,
      email_confirm: true,
      user_metadata: { display_name: name },
    });
    if (error) throw error;
    const sb = createClient(URL!, PUBLISHABLE!, { auth: { persistSession: false } });
    const { error: signInError } = await sb.auth.signInWithPassword({ email, password: PASSWORD });
    if (signInError) throw signInError;
    return { id: data.user.id, sb };
  }

  beforeAll(async () => {
    service = createClient(URL!, SECRET!, { auth: { persistSession: false } });
    [alice, bob, admin] = await Promise.all([makeUser("alice"), makeUser("bob"), makeUser("admin")]);
    const { error: roleError } = await service.from("user_roles").insert({ user_id: admin.id, role: "admin" });
    if (roleError) throw roleError;

    // Alice's private data, written as Alice.
    const { data: entry, error: entryError } = await alice.sb
      .from("daily_entries")
      .insert({ user_id: alice.id, entry_date: "2026-12-10", note_enc: bytes(40), note_iv: bytes(12) })
      .select("id")
      .single();
    if (entryError) throw entryError;
    aliceEntryId = entry.id;

    alicePhotoPath = `${alice.id}/photo-${run}.bin`;
    const { error: uploadError } = await alice.sb.storage
      .from(BUCKET)
      .upload(alicePhotoPath, new Blob([new Uint8Array(64)], { type: "application/octet-stream" }));
    if (uploadError) throw uploadError;

    const { error: photoError } = await alice.sb.from("photos").insert({
      user_id: alice.id,
      entry_id: aliceEntryId,
      storage_path: alicePhotoPath,
      thumb_path: alicePhotoPath,
      iv: bytes(12),
      thumb_iv: bytes(12),
      key_version: 1,
      source: "camera",
    });
    if (photoError) throw photoError;

    const { error: keyError } = await alice.sb.from("user_keys").insert({
      user_id: alice.id,
      key_version: 1,
      wrapped_by_passcode: bytes(60),
      passcode_salt: bytes(16),
      wrapped_by_recovery: bytes(60),
      recovery_salt: bytes(16),
      kdf_params: { alg: "argon2id", memoryKiB: 65536, iterations: 3, parallelism: 1 },
    });
    if (keyError) throw keyError;
  }, 60_000);

  afterAll(async () => {
    if (!service) return;
    await service.storage.from(BUCKET).remove([alicePhotoPath]).catch(() => {});
    for (const u of [alice, bob, admin]) {
      if (u) await service.auth.admin.deleteUser(u.id);
    }
  });

  it("Alice can read her own data", async () => {
    const { data: photos } = await alice.sb.from("photos").select("id");
    expect(photos).toHaveLength(1);
    const { data: file, error } = await alice.sb.storage.from(BUCKET).download(alicePhotoPath);
    expect(error).toBeNull();
    expect(file?.size).toBe(64);
  });

  for (const who of ["bob", "admin"] as const) {
    describe(`${who} cannot see Alice's data`, () => {
      const user = () => (who === "bob" ? bob : admin);

      it.each(["photos", "daily_entries", "user_keys", "routine_items", "routine_checks"])("table %s", async (table) => {
        const { data, error } = await user().sb.from(table).select("*").eq("user_id", alice.id);
        expect(error).toBeNull();
        expect(data).toEqual([]);
      });

      it("profile", async () => {
        const { data } = await user().sb.from("profiles").select("*").eq("id", alice.id);
        expect(data).toEqual([]);
      });

      it("photo file download", async () => {
        const { data, error } = await user().sb.storage.from(BUCKET).download(alicePhotoPath);
        expect(data).toBeNull();
        expect(error).not.toBeNull();
      });

      it("signed URL for the photo", async () => {
        const { data } = await user().sb.storage.from(BUCKET).createSignedUrl(alicePhotoPath, 60);
        expect(data?.signedUrl).toBeFalsy();
      });

      it("listing her folder", async () => {
        const { data } = await user().sb.storage.from(BUCKET).list(alice.id);
        expect(data ?? []).toEqual([]);
      });
    });
  }

  it("Bob cannot write into Alice's folder or delete her photo", async () => {
    const { error: uploadError } = await bob.sb.storage
      .from(BUCKET)
      .upload(`${alice.id}/evil.bin`, new Blob([new Uint8Array(8)], { type: "application/octet-stream" }));
    expect(uploadError).not.toBeNull();

    await bob.sb.storage.from(BUCKET).remove([alicePhotoPath]);
    const { data } = await service.storage.from(BUCKET).list(alice.id);
    expect(data?.map((o) => o.name)).toContain(`photo-${run}.bin`);
  });

  it("Bob cannot insert rows as Alice", async () => {
    const { error } = await bob.sb
      .from("daily_entries")
      .insert({ user_id: alice.id, entry_date: "2026-12-11" });
    expect(error).not.toBeNull();
  });

  it("Bob cannot attach his routine check to Alice's entry", async () => {
    const { data: item } = await bob.sb
      .from("routine_items")
      .insert({ user_id: bob.id, period: "morning", name: "Toner" })
      .select("id")
      .single();
    const { error } = await bob.sb
      .from("routine_checks")
      .insert({ entry_id: aliceEntryId, routine_item_id: item!.id, user_id: bob.id });
    expect(error).not.toBeNull();
  });

  it("Bob cannot point a photo row at Alice's folder", async () => {
    const { data: entry } = await bob.sb
      .from("daily_entries")
      .insert({ user_id: bob.id, entry_date: "2026-12-10" })
      .select("id")
      .single();
    const { error } = await bob.sb.from("photos").insert({
      user_id: bob.id,
      entry_id: entry!.id,
      storage_path: alicePhotoPath,
      thumb_path: alicePhotoPath,
      iv: bytes(12),
      thumb_iv: bytes(12),
      key_version: 1,
      source: "camera",
    });
    expect(error).not.toBeNull();
  });

  it("users cannot make themselves admin or change their account status", async () => {
    const { error: roleError } = await bob.sb.from("user_roles").insert({ user_id: bob.id, role: "admin" });
    expect(roleError).not.toBeNull();

    const { error: statusError } = await bob.sb.from("profiles").update({ status: "disabled" }).eq("id", bob.id);
    expect(statusError).not.toBeNull();
  });

  it("users can update their own allowed profile fields", async () => {
    const { error } = await bob.sb.from("profiles").update({ unlock_day: 7 }).eq("id", bob.id);
    expect(error).toBeNull();
    const { error: badValue } = await bob.sb.from("profiles").update({ unlock_day: 10 }).eq("id", bob.id);
    expect(badValue).not.toBeNull();
  });

  it("staff functions refuse regular users, and admins until two-step login", async () => {
    for (const fn of ["admin_metrics", "admin_list_users", "admin_audit_log"]) {
      const { error: bobError } = await bob.sb.rpc(fn);
      expect(bobError?.message).toBe("forbidden");
      const { error: aal1Error } = await admin.sb.rpc(fn);
      expect(aal1Error?.message).toBe("mfa_required");
    }
    const { error: helperError } = await bob.sb.rpc("assert_staff");
    expect(helperError).not.toBeNull();
  });

  it("after two-step login, admins get counts and account details only", async () => {
    const { data: factor, error: enrollError } = await admin.sb.auth.mfa.enroll({ factorType: "totp" });
    if (enrollError) throw enrollError;
    const { error: verifyError } = await admin.sb.auth.mfa.challengeAndVerify({
      factorId: factor.id,
      code: totp(factor.totp.secret),
    });
    if (verifyError) throw verifyError;

    const { data: metrics, error } = await admin.sb.rpc("admin_metrics");
    expect(error).toBeNull();
    expect(Object.keys(metrics[0]).sort()).toEqual(
      [
        "active_users_7d", "disabled_users", "new_users_7d", "onboarded_users", "photos_today",
        "photos_total", "reached_unlock", "total_users", "users_with_photos",
      ].sort(),
    );

    const { data: users } = await admin.sb.rpc("admin_list_users");
    const aliceRow = users.find((u: { id: string }) => u.id === alice.id);
    expect(aliceRow.photo_count).toBe(1);
    expect(aliceRow.journey_days).toBe(1);
    for (const column of Object.keys(aliceRow)) {
      expect(column).not.toMatch(/note|iv|path|key|name_enc/);
    }

    const { error: auditError } = await admin.sb.rpc("admin_audit_log", { max_rows: 5 });
    expect(auditError).toBeNull();

    // Two-step login doesn't open anyone's content either.
    const { data: photos } = await admin.sb.from("photos").select("*").eq("user_id", alice.id);
    expect(photos ?? []).toEqual([]);
    const { data: file } = await admin.sb.storage.from(BUCKET).download(alicePhotoPath);
    expect(file).toBeNull();
    const { error: auditWrite } = await admin.sb.from("audit_log").insert({ action: "user.delete" });
    expect(auditWrite).not.toBeNull();
  });

  it("signed-out visitors see nothing", async () => {
    const anon = createClient(URL!, PUBLISHABLE!, { auth: { persistSession: false } });
    const { data } = await anon.from("photos").select("*");
    expect(data ?? []).toEqual([]);
    const { data: file } = await anon.storage.from(BUCKET).download(alicePhotoPath);
    expect(file).toBeNull();
  });
});
