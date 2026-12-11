"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button, Card, Notice, errorMessage } from "@/components/ui";
import {
  MAX_NOTE_LENGTH,
  PERIODS,
  ensureEntry,
  getDay,
  listRoutine,
  saveNote,
  setChecked,
  type RoutineItem,
} from "@/lib/journal";
import { getSupabase } from "@/lib/supabase/client";

type Props = { userId: string; date: string; photoKey: CryptoKey };

type Loaded = { items: RoutineItem[]; checked: Set<string>; entryId: string | null; savedNote: string };

/** Today's routine checklist and encrypted skin note. */
export function DayPanel({ userId, date, photoKey }: Props) {
  const [data, setData] = useState<Loaded | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const sb = getSupabase();
    Promise.all([listRoutine(sb, userId), getDay(sb, userId, date, photoKey)]).then(
      ([items, day]) =>
        !cancelled &&
        setData({ items, checked: day.checkedItemIds, entryId: day.entryId, savedNote: day.note }),
      (err) => !cancelled && setLoadError(errorMessage(err)),
    );
    return () => {
      cancelled = true;
    };
  }, [userId, date, photoKey]);

  // The day's entry is created on the first tick or note, then reused.
  const entryPromise = useRef<Promise<string> | null>(null);
  function entryId(): Promise<string> {
    if (data?.entryId) return Promise.resolve(data.entryId);
    entryPromise.current ??= ensureEntry(getSupabase(), userId, date).then((id) => {
      setData((prev) => (prev ? { ...prev, entryId: id } : prev));
      return id;
    }, (err) => {
      entryPromise.current = null; // let the next tick or save try again
      throw err;
    });
    return entryPromise.current;
  }

  if (loadError) return <Notice tone="error">{loadError}</Notice>;

  // Rendered as two cards that sit in the Today page's grid.
  return (
    <>
      <Checklist
        data={data}
        onToggle={async (itemId, checked) => {
          setData((prev) => prev && { ...prev, checked: toggled(prev.checked, itemId, checked) });
          try {
            await setChecked(getSupabase(), { userId, entryId: await entryId(), itemId, checked });
          } catch (err) {
            setData((prev) => prev && { ...prev, checked: toggled(prev.checked, itemId, !checked) });
            throw err;
          }
        }}
      />
      <SkinNote
        key={data ? "loaded" : "loading"}
        savedNote={data?.savedNote ?? null}
        onSave={async (text) => {
          await saveNote(getSupabase(), { entryId: await entryId(), key: photoKey, text });
          setData((prev) => prev && { ...prev, savedNote: text.trim() });
        }}
      />
    </>
  );
}

function toggled(set: Set<string>, id: string, on: boolean): Set<string> {
  const next = new Set(set);
  if (on) next.add(id);
  else next.delete(id);
  return next;
}

function Checklist({
  data,
  onToggle,
}: {
  data: Loaded | null;
  onToggle: (itemId: string, checked: boolean) => Promise<void>;
}) {
  const [error, setError] = useState<string | null>(null);
  const items = data?.items ?? [];
  const done = items.filter((i) => data?.checked.has(i.id)).length;

  return (
    <Card>
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-xl font-bold">Routine</h2>
        {items.length > 0 && (
          <p className="text-sm text-muted">
            {done} of {items.length} done
          </p>
        )}
      </div>

      {data === null ? (
        <p className="mt-3 text-sm text-muted">Loading…</p>
      ) : items.length === 0 ? (
        <p className="mt-3 text-sm text-muted">
          You haven&apos;t added any steps yet.{" "}
          <Link href="/routine" className="text-accent underline underline-offset-4">
            Set up your routine
          </Link>
        </p>
      ) : (
        <div className="mt-3 space-y-4">
          {PERIODS.map((period) => {
            const list = items.filter((i) => i.period === period).sort((a, b) => a.position - b.position);
            if (list.length === 0) return null;
            return (
              <fieldset key={period}>
                <legend className="mb-1 text-xs font-medium uppercase tracking-wide text-muted">{period}</legend>
                <ul>
                  {list.map((item) => {
                    const checked = data.checked.has(item.id);
                    return (
                      <li key={item.id}>
                        <label className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm hover:bg-accent-soft/60">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              setError(null);
                              onToggle(item.id, e.target.checked).catch((err) =>
                                setError(`That didn't save. ${errorMessage(err)}`),
                              );
                            }}
                            className="h-4 w-4 accent-[var(--color-accent)]"
                          />
                          <span className={checked ? "text-muted line-through" : ""}>{item.name}</span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </fieldset>
            );
          })}
          <Link href="/routine" className="inline-block text-sm text-accent underline underline-offset-4">
            Edit routine
          </Link>
        </div>
      )}
      {error && (
        <div className="mt-4">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
    </Card>
  );
}

function SkinNote({ savedNote, onSave }: { savedNote: string | null; onSave: (text: string) => Promise<void> }) {
  const [text, setText] = useState(savedNote ?? "");
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ tone: "success" | "error"; message: string } | null>(null);
  const changed = savedNote !== null && text.trim() !== savedNote;

  async function save() {
    setSaving(true);
    setStatus(null);
    try {
      await onSave(text);
      setStatus({ tone: "success", message: "Saved, encrypted on this device." });
    } catch (err) {
      setStatus({ tone: "error", message: `Your note wasn't saved. ${errorMessage(err)}` });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <h2 className="text-xl font-bold">How&apos;s your skin today?</h2>
      <label htmlFor="skin-note" className="sr-only">
        How&apos;s your skin today?
      </label>
      <textarea
        id="skin-note"
        value={text}
        disabled={savedNote === null}
        maxLength={MAX_NOTE_LENGTH}
        rows={7}
        onChange={(e) => {
          setText(e.target.value);
          setStatus(null);
        }}
        placeholder={savedNote === null ? "Loading…" : "Breakouts, dryness, a new product, how much you slept…"}
        className="mt-3 w-full resize-y rounded-xl border border-line bg-white px-3 py-2.5 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/20"
      />
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">Only you can read this.</p>
        <Button className="px-4 py-2 text-sm" onClick={save} busy={saving} disabled={!changed}>
          Save note
        </Button>
      </div>
      {status && (
        <div className="mt-3">
          <Notice tone={status.tone}>{status.message}</Notice>
        </div>
      )}
    </Card>
  );
}
