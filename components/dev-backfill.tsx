"use client";

import { useState } from "react";
import { Button, Card, Notice, errorMessage } from "@/components/ui";
import { addDays, todayIn } from "@/lib/journey";
import { processFile } from "@/lib/photos/process";
import { savePhoto } from "@/lib/photos/store";
import { getSupabase } from "@/lib/supabase/client";

/**
 * Development only: save a photo under an earlier date, so the Progress page
 * (before & after, flipbook) can be tried without waiting a week. Photos are
 * encrypted exactly like real ones. Never rendered in production builds.
 */
export function DevBackfill(props: { userId: string; timezone: string; photoKey: CryptoKey; keyVersion: number }) {
  const today = todayIn(props.timezone);
  const [date, setDate] = useState(addDays(today, -1));
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ tone: "success" | "error"; message: string } | null>(null);

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    setStatus(null);
    try {
      // Several files fill consecutive days, starting from the chosen date.
      const list = [...files].sort((a, b) => a.name.localeCompare(b.name));
      for (let i = 0; i < list.length; i++) {
        const day = addDays(date, i);
        if (day > today) throw new Error(`Stopped at ${day}: photos can't be dated in the future.`);
        await savePhoto(getSupabase(), {
          userId: props.userId,
          entryDate: day,
          key: props.photoKey,
          keyVersion: props.keyVersion,
          photo: await processFile(list[i]),
          source: "upload",
        });
      }
      setStatus({ tone: "success", message: `Saved ${list.length} photo(s) from ${date}. Open Progress to see them.` });
    } catch (err) {
      setStatus({ tone: "error", message: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="border-dashed">
      <h2 className="text-2xl font-bold">Developer: add past photos</h2>
      <p className="mt-2 text-sm text-muted">
        Only shown while running locally. Pick a start date, then choose one or more images. They fill consecutive days
        from that date and replace any photo already on those days.
      </p>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Start date
          <input
            type="date"
            value={date}
            max={today}
            onChange={(e) => setDate(e.target.value)}
            className="rounded-xl border border-line bg-white px-3 py-2.5 font-normal"
          />
        </label>
        <label>
          <span className="sr-only">Choose images</span>
          <input
            type="file"
            accept="image/*"
            multiple
            disabled={busy || !date}
            onChange={(e) => {
              void onFiles(e.target.files);
              e.target.value = "";
            }}
            className="text-sm"
          />
        </label>
        {busy && <Button variant="secondary" busy disabled />}
      </div>
      {status && (
        <div className="mt-4">
          <Notice tone={status.tone}>{status.message}</Notice>
        </div>
      )}
    </Card>
  );
}
