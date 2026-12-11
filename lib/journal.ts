"use client";

// Routine items, daily check-offs and the encrypted daily note. Runs in the
// browser as the signed-in user; RLS only ever exposes the user's own rows.

import type { SupabaseClient } from "@supabase/supabase-js";
import { fromPgBytea, toPgBytea } from "./crypto/bytes";
import { decryptText, encryptText } from "./crypto/encrypt";

export type Period = "morning" | "evening";
export const PERIODS: Period[] = ["morning", "evening"];
export const MAX_ITEM_NAME = 80;
/** Keeps the ciphertext under the database's 8 KB limit even for 4-byte characters. */
export const MAX_NOTE_LENGTH = 2000;

export type RoutineItem = { id: string; period: Period; name: string; position: number };

// ---------------------------------------------------------------------------
// Days
// ---------------------------------------------------------------------------

/** The id of the user's entry for a date, creating it if needed. */
export async function ensureEntry(sb: SupabaseClient, userId: string, entryDate: string): Promise<string> {
  const { data, error } = await sb
    .from("daily_entries")
    .upsert({ user_id: userId, entry_date: entryDate }, { onConflict: "user_id,entry_date" })
    .select("id")
    .single<{ id: string }>();
  if (error) throw error;
  return data.id;
}

export type Day = { entryId: string | null; checkedItemIds: Set<string>; note: string };

type DayRow = {
  id: string;
  note_enc: string | null;
  note_iv: string | null;
  routine_checks: { routine_item_id: string }[];
};

/** A day's check-offs and decrypted note. Nothing is created if the day has no entry yet. */
export async function getDay(sb: SupabaseClient, userId: string, entryDate: string, key: CryptoKey): Promise<Day> {
  const { data, error } = await sb
    .from("daily_entries")
    .select("id, note_enc, note_iv, routine_checks(routine_item_id)")
    .eq("user_id", userId)
    .eq("entry_date", entryDate)
    .maybeSingle<DayRow>();
  if (error) throw error;
  if (!data) return { entryId: null, checkedItemIds: new Set(), note: "" };

  let note = "";
  if (data.note_enc && data.note_iv) {
    note = await decryptText(key, fromPgBytea(data.note_iv), fromPgBytea(data.note_enc)).catch(() => {
      throw new Error("Today's note couldn't be decrypted on this device.");
    });
  }
  return {
    entryId: data.id,
    checkedItemIds: new Set(data.routine_checks.map((c) => c.routine_item_id)),
    note,
  };
}

export async function setChecked(
  sb: SupabaseClient,
  opts: { userId: string; entryId: string; itemId: string; checked: boolean },
) {
  const { userId, entryId, itemId, checked } = opts;
  if (checked) {
    const { error } = await sb
      .from("routine_checks")
      .upsert(
        { entry_id: entryId, routine_item_id: itemId, user_id: userId },
        { onConflict: "entry_id,routine_item_id", ignoreDuplicates: true },
      );
    if (error) throw error;
  } else {
    const { error } = await sb
      .from("routine_checks")
      .delete()
      .eq("entry_id", entryId)
      .eq("routine_item_id", itemId);
    if (error) throw error;
  }
}

/** Encrypts the note on this device and saves it. An empty note clears it. */
export async function saveNote(sb: SupabaseClient, opts: { entryId: string; key: CryptoKey; text: string }) {
  const text = opts.text.trim();
  if (text.length > MAX_NOTE_LENGTH) throw new Error(`Notes can be up to ${MAX_NOTE_LENGTH} characters.`);
  let update: { note_enc: string | null; note_iv: string | null } = { note_enc: null, note_iv: null };
  if (text) {
    const { iv, ciphertext } = await encryptText(opts.key, text);
    update = { note_enc: toPgBytea(ciphertext), note_iv: toPgBytea(iv) };
  }
  const { error } = await sb.from("daily_entries").update(update).eq("id", opts.entryId);
  if (error) throw error;
}

// ---------------------------------------------------------------------------
// Routine
// ---------------------------------------------------------------------------

export function validItemName(name: string): string {
  const trimmed = name.trim().replace(/\s+/g, " ");
  if (!trimmed) throw new Error("Give the step a name.");
  if (trimmed.length > MAX_ITEM_NAME) throw new Error(`Names can be up to ${MAX_ITEM_NAME} characters.`);
  return trimmed;
}

/** Current routine (removed steps excluded), in display order. */
export async function listRoutine(sb: SupabaseClient, userId: string): Promise<RoutineItem[]> {
  const { data, error } = await sb
    .from("routine_items")
    .select("id, period, name, position")
    .eq("user_id", userId)
    .is("archived_at", null)
    .order("position")
    .order("created_at");
  if (error) throw error;
  return data as RoutineItem[];
}

export async function addRoutineItem(
  sb: SupabaseClient,
  opts: { userId: string; period: Period; name: string; position: number },
): Promise<RoutineItem> {
  const { data, error } = await sb
    .from("routine_items")
    .insert({ user_id: opts.userId, period: opts.period, name: validItemName(opts.name), position: opts.position })
    .select("id, period, name, position")
    .single<RoutineItem>();
  if (error) throw error;
  return data;
}

export async function renameRoutineItem(sb: SupabaseClient, itemId: string, name: string) {
  const { error } = await sb.from("routine_items").update({ name: validItemName(name) }).eq("id", itemId);
  if (error) throw error;
}

/**
 * Removing a step hides it from the routine but keeps it in the database,
 * so days it was ticked on still show it.
 */
export async function removeRoutineItem(sb: SupabaseClient, itemId: string) {
  const { error } = await sb
    .from("routine_items")
    .update({ archived_at: new Date().toISOString() })
    .eq("id", itemId);
  if (error) throw error;
}

/** Saves a new order for one period's steps. */
export async function reorderRoutine(sb: SupabaseClient, items: RoutineItem[]) {
  const results = await Promise.all(
    items.map((item, position) => sb.from("routine_items").update({ position }).eq("id", item.id)),
  );
  const failed = results.find((r) => r.error);
  if (failed?.error) throw failed.error;
}

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------

export type DaySummary = {
  note: string;
  /** Names of the steps ticked that day, including steps since removed from the routine. */
  done: { period: Period; name: string }[];
};

type CheckedItem = { name: string; period: Period; position: number };
type HistoryRow = {
  entry_date: string;
  note_enc: string | null;
  note_iv: string | null;
  // A single related row comes back as an object; typed loosely to accept either shape.
  routine_checks: { routine_items: CheckedItem | CheckedItem[] | null }[];
};

/** Every day's decrypted note and ticked steps, keyed by date. Decryption happens here, in the browser. */
export async function listDaySummaries(
  sb: SupabaseClient,
  userId: string,
  key: CryptoKey,
): Promise<Map<string, DaySummary>> {
  const { data, error } = await sb
    .from("daily_entries")
    .select("entry_date, note_enc, note_iv, routine_checks(routine_items(name, period, position))")
    .eq("user_id", userId);
  if (error) throw error;

  const days = new Map<string, DaySummary>();
  await Promise.all(
    (data as unknown as HistoryRow[]).map(async (row) => {
      let note = "";
      if (row.note_enc && row.note_iv) {
        note = await decryptText(key, fromPgBytea(row.note_iv), fromPgBytea(row.note_enc)).catch(
          () => "(This note couldn't be decrypted on this device.)",
        );
      }
      const done = row.routine_checks
        .flatMap((c) => (Array.isArray(c.routine_items) ? c.routine_items : c.routine_items ? [c.routine_items] : []))
        .sort((a, b) => PERIODS.indexOf(a.period) - PERIODS.indexOf(b.period) || a.position - b.position)
        .map(({ period, name }) => ({ period, name }));
      if (note || done.length) days.set(row.entry_date, { note, done });
    }),
  );
  return days;
}
