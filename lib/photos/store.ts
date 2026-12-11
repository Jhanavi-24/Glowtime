"use client";

// Saving and loading encrypted daily photos. Runs in the browser as the signed-in
// user: storage policies only allow reads and writes inside the user's own folder,
// and RLS only shows the user's own rows. Only ciphertext ever leaves the device.

import type { SupabaseClient } from "@supabase/supabase-js";
import { fromPgBytea, toPgBytea } from "../crypto/bytes";
import { decryptBytes, encryptBytes } from "../crypto/encrypt";
import { PHOTO_BUCKET } from "../supabase/env";
import { sniffImageType, type ProcessedPhoto } from "./process";

export type PhotoMeta = {
  id: string;
  entryDate: string;
  storagePath: string;
  thumbPath: string;
  iv: Uint8Array<ArrayBuffer>;
  thumbIv: Uint8Array<ArrayBuffer>;
  keyVersion: number;
};

type PhotoRow = {
  id: string;
  storage_path: string;
  thumb_path: string;
  iv: string;
  thumb_iv: string;
  key_version: number;
  daily_entries: { entry_date: string } | { entry_date: string }[] | null;
};

const PHOTO_COLUMNS = "id, storage_path, thumb_path, iv, thumb_iv, key_version, daily_entries(entry_date)";

function toMeta(row: PhotoRow): PhotoMeta {
  const entry = Array.isArray(row.daily_entries) ? row.daily_entries[0] : row.daily_entries;
  if (!entry) throw new Error("Photo is missing its day");
  return {
    id: row.id,
    entryDate: entry.entry_date,
    storagePath: row.storage_path,
    thumbPath: row.thumb_path,
    iv: fromPgBytea(row.iv),
    thumbIv: fromPgBytea(row.thumb_iv),
    keyVersion: row.key_version,
  };
}

/** All of the user's photos, oldest day first. Metadata only, no image bytes. */
export async function listPhotos(sb: SupabaseClient, userId: string): Promise<PhotoMeta[]> {
  const { data, error } = await sb.from("photos").select(PHOTO_COLUMNS).eq("user_id", userId);
  if (error) throw error;
  return (data as PhotoRow[]).map(toMeta).sort((a, b) => a.entryDate.localeCompare(b.entryDate));
}

async function upload(sb: SupabaseClient, path: string, bytes: Uint8Array<ArrayBuffer>) {
  const { error } = await sb.storage
    .from(PHOTO_BUCKET)
    .upload(path, new Blob([bytes], { type: "application/octet-stream" }), {
      contentType: "application/octet-stream",
      upsert: false,
    });
  if (error) throw error;
}

/**
 * Encrypts and saves the photo for a day. If that day already has a photo
 * (a retake), the new one replaces it and the old files are deleted.
 */
export async function savePhoto(
  sb: SupabaseClient,
  opts: {
    userId: string;
    entryDate: string;
    key: CryptoKey;
    keyVersion: number;
    photo: ProcessedPhoto;
    source: "camera" | "upload";
  },
): Promise<void> {
  const { userId, entryDate, key, keyVersion, photo, source } = opts;

  // 1. Encrypt on this device.
  const [full, thumb] = await Promise.all([encryptBytes(key, photo.full), encryptBytes(key, photo.thumb)]);

  // 2. The day's entry (created on the first photo or check-off of the day).
  const { data: entry, error: entryError } = await sb
    .from("daily_entries")
    .upsert({ user_id: userId, entry_date: entryDate }, { onConflict: "user_id,entry_date" })
    .select("id")
    .single<{ id: string }>();
  if (entryError) throw entryError;

  const { data: previous, error: previousError } = await sb
    .from("photos")
    .select("storage_path, thumb_path")
    .eq("entry_id", entry.id)
    .maybeSingle<{ storage_path: string; thumb_path: string }>();
  if (previousError) throw previousError;

  // 3. Upload the ciphertext under fresh, random names (they reveal nothing).
  const photoId = crypto.randomUUID();
  const storagePath = `${userId}/${photoId}.bin`;
  const thumbPath = `${userId}/${photoId}.thumb.bin`;
  await upload(sb, storagePath, full.ciphertext);
  try {
    await upload(sb, thumbPath, thumb.ciphertext);

    // 4. Record it. One photo per day: a retake replaces the row.
    const { error } = await sb.from("photos").upsert(
      {
        id: photoId,
        user_id: userId,
        entry_id: entry.id,
        storage_path: storagePath,
        thumb_path: thumbPath,
        iv: toPgBytea(full.iv),
        thumb_iv: toPgBytea(thumb.iv),
        key_version: keyVersion,
        source,
        width: photo.width,
        height: photo.height,
        created_at: new Date().toISOString(),
      },
      { onConflict: "entry_id" },
    );
    if (error) throw error;
  } catch (err) {
    await sb.storage.from(PHOTO_BUCKET).remove([storagePath, thumbPath]);
    throw err;
  }

  // 5. Remove the replaced photo's files. A failure here only leaves unreadable
  //    ciphertext behind, so it doesn't fail the save.
  if (previous) {
    const { error } = await sb.storage.from(PHOTO_BUCKET).remove([previous.storage_path, previous.thumb_path]);
    if (error) console.warn("Couldn't remove replaced photo files", error);
  }
}

/**
 * Downloads and decrypts one image, returning an object URL that only exists in
 * this tab's memory. Call URL.revokeObjectURL when it's no longer shown.
 */
export async function loadPhotoUrl(
  sb: SupabaseClient,
  key: CryptoKey,
  photo: PhotoMeta,
  size: "full" | "thumb",
): Promise<string> {
  const path = size === "full" ? photo.storagePath : photo.thumbPath;
  const iv = size === "full" ? photo.iv : photo.thumbIv;
  const { data, error } = await sb.storage.from(PHOTO_BUCKET).download(path);
  if (error) throw error;
  const bytes = await decryptBytes(key, iv, new Uint8Array(await data.arrayBuffer())).catch(() => {
    throw new Error("This photo couldn't be decrypted on this device.");
  });
  return URL.createObjectURL(new Blob([bytes], { type: sniffImageType(bytes) }));
}
