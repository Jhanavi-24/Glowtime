"use client";

import { useEffect, useState } from "react";
import { getSupabase } from "../supabase/client";
import { loadPhotoUrl, type PhotoMeta } from "./store";

type State = { key: string; url: string | null; error: string | null };

/**
 * Downloads and decrypts a photo for display. The decrypted image lives only
 * in this tab's memory and is released when the photo changes or the
 * component unmounts.
 */
export function useDecryptedPhoto(
  photo: PhotoMeta | null | undefined,
  size: "full" | "thumb",
  key: CryptoKey,
): { url: string | null; error: string | null; loading: boolean } {
  const want = photo ? `${photo.id}:${size}` : "";
  const [state, setState] = useState<State>({ key: "", url: null, error: null });

  useEffect(() => {
    if (!photo) return;
    let cancelled = false;
    let url: string | null = null;
    loadPhotoUrl(getSupabase(), key, photo, size).then(
      (u) => {
        if (cancelled) return URL.revokeObjectURL(u);
        url = u;
        setState({ key: `${photo.id}:${size}`, url: u, error: null });
      },
      (err: unknown) => {
        if (!cancelled) {
          setState({ key: `${photo.id}:${size}`, url: null, error: err instanceof Error ? err.message : "Couldn't load photo." });
        }
      },
    );
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
    // The photo's id identifies it; the object itself is re-created on every list refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [want, key]);

  if (!photo || state.key !== want) return { url: null, error: null, loading: !!photo };
  return { url: state.url, error: state.error, loading: false };
}
