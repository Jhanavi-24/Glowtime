"use client";

import type { User } from "@supabase/supabase-js";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { getProfile, type Profile } from "./data";
import { getSupabase } from "./supabase/client";

export type Account = { user: User; profile: Profile };

/** Loads the signed-in user and their profile; sends signed-out visitors to /auth. */
export function useAccount() {
  const router = useRouter();
  const [account, setAccount] = useState<Account | null>(null);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => {
    try {
      const sb = getSupabase();
      const { data } = await sb.auth.getUser();
      if (!data.user) {
        router.replace(`/auth?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
        return;
      }
      const profile = await getProfile(sb, data.user.id);
      if (!profile) throw new Error("Your profile couldn't be loaded.");
      setAccount({ user: data.user, profile });
    } catch (err) {
      setError(err);
    }
  }, [router]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading from an external system
    load();
  }, [load]);

  return { account, error, reload: load };
}
