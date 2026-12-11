"use client";

// Browser-side data access. Every call runs as the signed-in user, so the
// database's RLS policies decide what is visible. There is no way to reach
// another user's rows from here.

import type { SupabaseClient } from "@supabase/supabase-js";
import { fromPgBytea, toPgBytea } from "./crypto/bytes";
import type { KdfParams, WrappedKeyRecord } from "./crypto/keys";
import { PHOTO_BUCKET } from "./supabase/env";
import type { UnlockDay } from "./journey";

export type Profile = {
  id: string;
  display_name: string;
  timezone: string;
  unlock_day: UnlockDay;
  reminder_time: string | null;
  onboarded_at: string | null;
};

export type ProfileUpdate = Partial<
  Pick<Profile, "display_name" | "timezone" | "unlock_day" | "reminder_time" | "onboarded_at">
>;

const PROFILE_COLUMNS = "id, display_name, timezone, unlock_day, reminder_time, onboarded_at";

export async function getProfile(sb: SupabaseClient, userId: string): Promise<Profile | null> {
  const { data, error } = await sb.from("profiles").select(PROFILE_COLUMNS).eq("id", userId).maybeSingle();
  if (error) throw error;
  return data as Profile | null;
}

export async function updateProfile(sb: SupabaseClient, userId: string, update: ProfileUpdate) {
  const { error } = await sb.from("profiles").update(update).eq("id", userId);
  if (error) throw error;
}

export async function isAdmin(sb: SupabaseClient, userId: string): Promise<boolean> {
  const { data, error } = await sb.from("user_roles").select("role").eq("user_id", userId);
  if (error) throw error;
  return (data ?? []).some((r) => r.role === "admin");
}

// ---------------------------------------------------------------------------
// Wrapped photo keys
// ---------------------------------------------------------------------------

type KeyRow = {
  key_version: number;
  wrapped_by_passcode: string;
  passcode_salt: string;
  wrapped_by_recovery: string;
  recovery_salt: string;
  kdf_params: KdfParams;
};

export async function getLatestKeyRecord(sb: SupabaseClient, userId: string): Promise<WrappedKeyRecord | null> {
  const { data, error } = await sb
    .from("user_keys")
    .select("key_version, wrapped_by_passcode, passcode_salt, wrapped_by_recovery, recovery_salt, kdf_params")
    .eq("user_id", userId)
    .order("key_version", { ascending: false })
    .limit(1)
    .maybeSingle<KeyRow>();
  if (error) throw error;
  if (!data) return null;
  return {
    keyVersion: data.key_version,
    wrappedByPasscode: fromPgBytea(data.wrapped_by_passcode),
    passcodeSalt: fromPgBytea(data.passcode_salt),
    wrappedByRecovery: fromPgBytea(data.wrapped_by_recovery),
    recoverySalt: fromPgBytea(data.recovery_salt),
    kdfParams: data.kdf_params,
  };
}

export async function saveKeyRecord(sb: SupabaseClient, userId: string, record: WrappedKeyRecord) {
  const { error } = await sb.from("user_keys").upsert(
    {
      user_id: userId,
      key_version: record.keyVersion,
      wrapped_by_passcode: toPgBytea(record.wrappedByPasscode),
      passcode_salt: toPgBytea(record.passcodeSalt),
      wrapped_by_recovery: toPgBytea(record.wrappedByRecovery),
      recovery_salt: toPgBytea(record.recoverySalt),
      kdf_params: record.kdfParams,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id,key_version" },
  );
  if (error) throw error;
}

/**
 * "I've lost my passcode and my recovery code": the encrypted photos and notes
 * can never be read again, so delete them (and the keys) and start over.
 * The routine and profile are kept.
 */
export async function startOverWithoutPhotos(sb: SupabaseClient, userId: string) {
  await deleteJournal(sb, userId);
  const { error: keysError } = await sb.from("user_keys").delete().eq("user_id", userId);
  if (keysError) throw keysError;
  const { error: profileError } = await sb.from("profiles").update({ onboarded_at: null }).eq("id", userId);
  if (profileError) throw profileError;
}

/** Deletes every photo, note and check-off. The routine, profile and keys are kept. */
export async function deleteJournal(sb: SupabaseClient, userId: string) {
  // Storage objects first, so no orphaned ciphertext is left behind.
  for (;;) {
    const { data: objects, error } = await sb.storage.from(PHOTO_BUCKET).list(userId, { limit: 100 });
    if (error) throw error;
    if (!objects?.length) break;
    const { error: removeError } = await sb.storage
      .from(PHOTO_BUCKET)
      .remove(objects.map((o) => `${userId}/${o.name}`));
    if (removeError) throw removeError;
  }
  // Deleting entries cascades to photos and routine checks.
  const { error: entriesError } = await sb.from("daily_entries").delete().eq("user_id", userId);
  if (entriesError) throw entriesError;
}
