"use client";

import { useEffect, useState } from "react";
import { getSupabase } from "../supabase/client";
import { loadPhotoUrl, type PhotoMeta } from "./store";

// Decrypted photos, kept for the life of this tab so moving between pages or
// scrubbing through days doesn't download and decrypt the same photo twice.
// They exist only in this tab's memory: signing out reloads the page, which
// discards all of them. File names change on every retake, so a cached photo
// can never be stale.
const cache = new Map<string, Promise<string>>();
const cacheKeys = new WeakMap<CryptoKey, number>();
let nextKeyId = 0;

function cacheKey(photo: PhotoMeta, size: "full" | "thumb", key: CryptoKey) {
  if (!cacheKeys.has(key)) cacheKeys.set(key, nextKeyId++);
  return `${cacheKeys.get(key)}:${size === "full" ? photo.storagePath : photo.thumbPath}`;
}

/** Decrypted object URL for a photo (cached). */
export function getPhotoUrl(photo: PhotoMeta, size: "full" | "thumb", key: CryptoKey): Promise<string> {
  const id = cacheKey(photo, size, key);
  let url = cache.get(id);
  if (!url) {
    url = loadPhotoUrl(getSupabase(), key, photo, size);
    url.catch(() => cache.delete(id)); // allow a retry after a failure
    cache.set(id, url);
  }
  return url;
}

/** Warm the cache for photos likely to be shown next, one at a time. */
export async function preloadPhotos(photos: PhotoMeta[], size: "full" | "thumb", key: CryptoKey) {
  for (const photo of photos) await getPhotoUrl(photo, size, key).catch(() => undefined);
}

type State = { id: string; url: string | null; error: string | null };

/** Downloads (or reuses) and decrypts a photo for display. */
export function useDecryptedPhoto(
  photo: PhotoMeta | null | undefined,
  size: "full" | "thumb",
  key: CryptoKey,
): { url: string | null; error: string | null; loading: boolean } {
  const want = photo ? cacheKey(photo, size, key) : "";
  const [state, setState] = useState<State>({ id: "", url: null, error: null });

  useEffect(() => {
    if (!photo) return;
    let cancelled = false;
    getPhotoUrl(photo, size, key).then(
      (url) => !cancelled && setState({ id: want, url, error: null }),
      (err: unknown) =>
        !cancelled &&
        setState({ id: want, url: null, error: err instanceof Error ? err.message : "Couldn't load photo." }),
    );
    return () => {
      cancelled = true;
    };
    // `want` identifies the photo; the object itself is re-created on every list refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [want]);

  if (!photo || state.id !== want) return { url: null, error: null, loading: !!photo };
  return { url: state.url, error: state.error, loading: false };
}
