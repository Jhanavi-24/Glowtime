"use client";

import { useState, useSyncExternalStore } from "react";
import { errorMessage } from "@/components/ui";
import { deleteJournal } from "@/lib/data";
import { todayIn } from "@/lib/journey";
import { getSupabase } from "@/lib/supabase/client";
import { getDayOffset, setDayOffset } from "@/lib/test-clock";

const subscribe = (onChange: () => void) => {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
};

function formatDay(date: string) {
  return new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );
}

/**
 * Development only: move "today" forward to try a multi-day journey in one
 * sitting. Every change reloads the page so all screens agree on the date.
 */
export function TestClockBar({ userId, timezone }: { userId: string; timezone: string }) {
  const offset = useSyncExternalStore(subscribe, getDayOffset, () => 0);
  const [busy, setBusy] = useState(false);

  function go(days: number) {
    setDayOffset(days);
    window.location.reload();
  }

  async function deleteAll() {
    if (!window.confirm("Delete ALL your photos, notes and ticks, and go back to the real date? Your routine is kept.")) {
      return;
    }
    setBusy(true);
    try {
      await deleteJournal(getSupabase(), userId);
      go(0);
    } catch (err) {
      window.alert(errorMessage(err));
      setBusy(false);
    }
  }

  const button =
    "rounded-lg border border-sun bg-white px-3 py-1.5 text-sm hover:bg-sun/30 disabled:opacity-40";

  return (
    <div className="border-b border-sun bg-sun/25 text-ink">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 sm:px-8">
        <p className="text-sm">
          <strong>Test clock</strong> (local only):{" "}
          {offset === 0 ? "real date" : `+${offset} ${offset === 1 ? "day" : "days"}`}, today is{" "}
          <strong>{formatDay(todayIn(timezone))}</strong>
        </p>
        <div className="flex flex-wrap gap-2">
          <button className={button} disabled={busy || offset === 0} onClick={() => go(offset - 1)}>
            ← Day back
          </button>
          <button className={button} disabled={busy} onClick={() => go(offset + 1)}>
            Next day →
          </button>
          <button className={button} disabled={busy || offset === 0} onClick={() => go(0)}>
            Real date
          </button>
          <button className={button} disabled={busy} onClick={deleteAll}>
            {busy ? "Deleting…" : "Delete test photos"}
          </button>
        </div>
      </div>
    </div>
  );
}
