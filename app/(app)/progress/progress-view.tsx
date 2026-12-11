"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { BeforeAfterSlider } from "@/components/before-after-slider";
import { Button, Card, Notice, Spinner, errorMessage } from "@/components/ui";
import { dayNumber, journeyStatus, todayIn } from "@/lib/journey";
import { listDaySummaries, type DaySummary } from "@/lib/journal";
import { listPhotos, type PhotoMeta } from "@/lib/photos/store";
import { getPhotoUrl, useDecryptedPhoto } from "@/lib/photos/use-decrypted-photo";
import { getSupabase } from "@/lib/supabase/client";
import { useApp } from "../app-shell";

type Tab = "before-after" | "compare" | "day-by-day";

function shortDate(date: string) {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );
}

export function ProgressView() {
  const { user, profile, photoKey } = useApp();
  const [photos, setPhotos] = useState<PhotoMeta[] | null>(null);
  const [days, setDays] = useState<Map<string, DaySummary> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab | null>(null);
  const [pair, setPair] = useState<[string, string] | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([listPhotos(getSupabase(), user.id), listDaySummaries(getSupabase(), user.id, photoKey)]).then(
      ([list, summaries]) => {
        if (cancelled) return;
        setPhotos(list);
        setDays(summaries);
      },
      (err) => !cancelled && setError(errorMessage(err)),
    );
    return () => {
      cancelled = true;
    };
  }, [user.id, photoKey]);

  if (error) return <Notice tone="error">{error}</Notice>;
  if (!photos || !days) return <Spinner />;

  const status = journeyStatus(photos.map((p) => p.entryDate), profile.unlock_day, todayIn(profile.timezone));
  const start = status.journeyStart;
  const label = (p: PhotoMeta) => `Day ${start ? dayNumber(start, p.entryDate) : 1} · ${shortDate(p.entryDate)}`;

  if (photos.length === 0) {
    return (
      <div className="space-y-5">
        <h1 className="text-3xl font-bold">Progress</h1>
        <Card>
          <p>
            No photos yet.{" "}
            <Link href="/today" className="text-accent underline underline-offset-4">
              Take your day 1 photo
            </Link>{" "}
            and your progress will build up here.
          </p>
        </Card>
      </div>
    );
  }

  const first = photos[0];
  const latest = photos.at(-1)!;
  const byId = (id: string | null) => photos.find((p) => p.id === id);
  const focused = byId(focusId) ?? latest;
  const focusIndex = photos.indexOf(focused);

  // Compare: the chosen pair, or the first and latest by default; earlier day on the left.
  const chosen = pair && byId(pair[0]) && byId(pair[1]) ? [byId(pair[0])!, byId(pair[1])!] : [first, latest];
  const [left, right] = [...chosen].sort((a, b) => a.entryDate.localeCompare(b.entryDate));

  const locked: Record<Tab, string | null> = {
    "before-after": status.beforeAfterUnlocked ? null : `Opens on day ${profile.unlock_day}`,
    "day-by-day": status.beforeAfterUnlocked ? null : `Opens on day ${profile.unlock_day}`,
    compare: status.compareUnlocked ? null : "Needs two days",
  };
  const activeTab: Tab = tab ?? (status.beforeAfterUnlocked ? "before-after" : status.compareUnlocked ? "compare" : "before-after");

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">Progress</h1>
        <div className="flex flex-wrap gap-2 text-sm">
          <Stat color="sky">
            {photos.length} {photos.length === 1 ? "photo" : "photos"}
          </Stat>
          <Stat color="sun">
            Day {status.today}
            {!status.beforeAfterUnlocked && ` of ${profile.unlock_day}`}
          </Stat>
          {status.streak > 0 && <Stat color="coral">{status.streak}-day streak</Stat>}
        </div>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        {/* Viewer */}
        <Card>
          <div role="tablist" aria-label="Progress views" className="flex gap-1 rounded-xl bg-accent-soft/60 p-1">
            {(
              [
                ["before-after", "Before & after"],
                ["compare", "Compare"],
                ["day-by-day", "Day by day"],
              ] as [Tab, string][]
            ).map(([id, name]) => (
              <button
                key={id}
                role="tab"
                aria-selected={activeTab === id}
                onClick={() => setTab(id)}
                className={`flex-1 rounded-lg px-2 py-2 text-sm font-medium transition ${
                  activeTab === id ? "bg-card shadow-sm" : "text-muted hover:text-ink"
                }`}
              >
                {name}
                {locked[id] && <span aria-label="locked"> 🔒</span>}
              </button>
            ))}
          </div>

          <div className="mt-5">
            {locked[activeTab] ? (
              <LockedView reason={locked[activeTab]!} tab={activeTab} unlockDay={profile.unlock_day} daysLeft={status.daysUntilUnlock} />
            ) : activeTab === "before-after" ? (
              <BeforeAfterPair before={first} after={latest} beforeLabel={label(first)} afterLabel={label(latest)} />
            ) : activeTab === "compare" ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <DaySelect label="Earlier" photos={photos} value={left.id} format={label} onChange={(id) => setPair([id, right.id])} />
                  <DaySelect label="Later" photos={photos} value={right.id} format={label} onChange={(id) => setPair([left.id, id])} />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <PhotoTile photo={left} caption={label(left)} />
                  <PhotoTile photo={right} caption={label(right)} />
                  <DayDetails summary={days.get(left.entryDate)} compact />
                  <DayDetails summary={days.get(right.entryDate)} compact />
                </div>
              </div>
            ) : (
              <Flipbook photos={photos} index={focusIndex} onIndex={(i) => setFocusId(photos[i].id)} label={label} />
            )}
          </div>
        </Card>

        {/* Timeline + selected day */}
        <div className="space-y-5">
          <Card>
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-xl font-bold">Every day so far</h2>
              <p className="text-xs text-muted">Tap a day for details</p>
            </div>
            <ul className="mt-4 grid max-h-[19rem] grid-cols-5 gap-2 overflow-y-auto pr-1 sm:grid-cols-6 lg:grid-cols-5 xl:grid-cols-6">
              {photos.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => setFocusId(p.id)}
                    aria-pressed={focused.id === p.id}
                    aria-label={label(p)}
                    className={`relative block w-full overflow-hidden rounded-lg border transition ${
                      focused.id === p.id ? "border-accent ring-2 ring-accent" : "border-line hover:border-accent"
                    }`}
                  >
                    <Thumb photo={p} />
                    <span className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-ink/55 px-1.5 py-0.5 text-[10px] text-cream">
                      {start ? dayNumber(start, p.entryDate) : 1}
                      {days.get(p.entryDate)?.note && <span aria-label="has a note">✎</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>

          <Card>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-xl font-bold">{label(focused)}</h2>
              <div className="flex gap-3 text-sm">
                {status.compareUnlocked && focused.id !== first.id && (
                  <button
                    className="text-accent underline underline-offset-4 hover:text-accent-dark"
                    onClick={() => {
                      setPair([first.id, focused.id]);
                      setTab("compare");
                    }}
                  >
                    Compare with day 1
                  </button>
                )}
                {!locked["day-by-day"] && (
                  <button
                    className="text-accent underline underline-offset-4 hover:text-accent-dark"
                    onClick={() => setTab("day-by-day")}
                  >
                    Show in day by day
                  </button>
                )}
              </div>
            </div>
            <div className="mt-3">
              <DayDetails summary={days.get(focused.entryDate)} />
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

const STAT_COLORS = {
  sky: "bg-sky/15 border-sky/40",
  sun: "bg-sun/30 border-sun",
  coral: "bg-coral/15 border-coral/40",
};

function Stat({ children, color }: { children: ReactNode; color: keyof typeof STAT_COLORS }) {
  return <span className={`rounded-full border px-3 py-1.5 text-ink ${STAT_COLORS[color]}`}>{children}</span>;
}

function LockedView({ reason, tab, unlockDay, daysLeft }: { reason: string; tab: Tab; unlockDay: number; daysLeft: number }) {
  return (
    <div className="flex items-center gap-5">
      <div className="grid aspect-[4/5] w-28 shrink-0 place-items-center rounded-xl border border-dashed border-peach bg-peach/15 text-muted">
        <svg viewBox="0 0 24 24" className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
          <rect x="5" y="11" width="14" height="10" rx="2" />
          <path d="M8 11V7a4 4 0 0 1 8 0v4" />
        </svg>
      </div>
      <div className="space-y-1.5">
        <p className="font-medium">
          {reason}
          {tab !== "compare" && daysLeft > 0 && ` · ${daysLeft} ${daysLeft === 1 ? "day" : "days"} to go`}
        </p>
        <p className="text-sm text-muted">
          {tab === "compare"
            ? "Take photos on two different days to compare them side by side."
            : `On day ${unlockDay} you'll see your day 1 photo next to your latest one and can flip through every day in between. You can change this to 7, 15 or 30 days in Settings.`}
        </p>
      </div>
    </div>
  );
}

function BeforeAfterPair(props: { before: PhotoMeta; after: PhotoMeta; beforeLabel: string; afterLabel: string }) {
  const { photoKey } = useApp();
  const before = useDecryptedPhoto(props.before, "full", photoKey);
  const after = useDecryptedPhoto(props.after, "full", photoKey);
  if (before.error || after.error) return <Notice tone="error">{before.error ?? after.error}</Notice>;
  return (
    <div className="mx-auto max-w-sm">
      <BeforeAfterSlider
        beforeUrl={before.url}
        afterUrl={after.url}
        beforeLabel={props.beforeLabel}
        afterLabel={props.afterLabel}
      />
      <p className="mt-2 text-center text-xs text-muted">Drag across the photo to compare.</p>
    </div>
  );
}

/** Flip through every photo in order, like a flipbook. The selected day is shared with the timeline. */
function Flipbook({
  photos,
  index,
  onIndex,
  label,
}: {
  photos: PhotoMeta[];
  index: number;
  onIndex: (i: number) => void;
  label: (p: PhotoMeta) => string;
}) {
  const { photoKey } = useApp();
  const [playing, setPlaying] = useState(false);
  const [loaded, setLoaded] = useState(0);
  const [shown, setShown] = useState<string | null>(null);
  const current = photos[index];

  // Decrypt every photo up front so scrubbing is instant.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      for (let i = 0; i < photos.length; i++) {
        await getPhotoUrl(photos[i], "full", photoKey).catch(() => undefined);
        if (cancelled) return;
        setLoaded(i + 1);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [photos, photoKey]);

  // Keep showing the previous frame until the next one is ready, so it never flashes blank.
  useEffect(() => {
    let cancelled = false;
    getPhotoUrl(current, "full", photoKey).then(
      (url) => !cancelled && setShown(url),
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [current, photoKey]);

  // Playback stops by itself on the last day.
  const last = photos.length - 1;
  const isPlaying = playing && index < last;
  useEffect(() => {
    if (!isPlaying) return;
    const timer = setTimeout(() => onIndex(Math.min(index + 1, last)), 450);
    return () => clearTimeout(timer);
  }, [isPlaying, index, last, onIndex]);

  const ready = loaded >= photos.length;

  return (
    <div className="mx-auto max-w-sm space-y-3">
      <div className="relative aspect-[4/5] overflow-hidden rounded-2xl border border-line bg-accent-soft">
        {shown ? (
          // eslint-disable-next-line @next/next/no-img-element -- local decrypted object URL
          <img src={shown} alt={label(current)} className="h-full w-full object-cover" />
        ) : (
          <p className="absolute inset-0 grid place-items-center text-muted">Decrypting…</p>
        )}
        <span className="absolute left-3 top-3 rounded-full bg-ink/60 px-3 py-1 text-sm text-cream">{label(current)}</span>
      </div>
      <div className="flex items-center gap-3">
        <Button
          variant="secondary"
          className="px-4 py-2 text-sm"
          disabled={!ready}
          onClick={() => {
            if (isPlaying) return setPlaying(false);
            if (index >= last) onIndex(0);
            setPlaying(true);
          }}
        >
          {isPlaying ? "Pause" : "Play"}
        </Button>
        <label className="flex-1">
          <span className="sr-only">Choose a day</span>
          <input
            type="range"
            min={0}
            max={last}
            value={index}
            onChange={(e) => {
              setPlaying(false);
              onIndex(Number(e.target.value));
            }}
            className="w-full accent-[var(--color-accent)]"
            aria-valuetext={label(current)}
          />
        </label>
      </div>
      {!ready && (
        <p className="text-xs text-muted">
          Decrypting {loaded} of {photos.length}…
        </p>
      )}
    </div>
  );
}

function DaySelect(props: {
  label: string;
  photos: PhotoMeta[];
  value: string;
  format: (p: PhotoMeta) => string;
  onChange: (id: string) => void;
}) {
  return (
    <label className="flex flex-col gap-1 text-xs font-medium text-muted">
      {props.label}
      <select
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        className="rounded-lg border border-line bg-white px-2.5 py-2 text-sm font-normal text-ink outline-none focus:border-accent"
      >
        {props.photos.map((p) => (
          <option key={p.id} value={p.id}>
            {props.format(p)}
          </option>
        ))}
      </select>
    </label>
  );
}

function PhotoTile({ photo, caption }: { photo: PhotoMeta; caption: string }) {
  const { photoKey } = useApp();
  const { url, error } = useDecryptedPhoto(photo, "full", photoKey);
  return (
    <div className="relative aspect-[4/5] overflow-hidden rounded-xl border border-line bg-accent-soft">
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- local decrypted object URL
        <img src={url} alt={caption} className="h-full w-full object-cover" />
      ) : (
        <p className="absolute inset-0 grid place-items-center p-2 text-center text-sm text-muted">{error ?? "Decrypting…"}</p>
      )}
      <span className="absolute left-2 top-2 rounded-full bg-ink/60 px-2.5 py-0.5 text-xs text-cream">{caption}</span>
    </div>
  );
}

function Thumb({ photo }: { photo: PhotoMeta }) {
  const { photoKey } = useApp();
  const { url, error } = useDecryptedPhoto(photo, "thumb", photoKey);
  return (
    <div className="relative aspect-[4/5] bg-accent-soft">
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- local decrypted object URL
        <img src={url} alt="" className="h-full w-full object-cover" />
      ) : (
        error && <span className="absolute inset-0 grid place-items-center text-xs text-danger">!</span>
      )}
    </div>
  );
}

/** A day's note and the routine steps ticked that day. */
function DayDetails({ summary, compact }: { summary: DaySummary | undefined; compact?: boolean }) {
  const morning = summary?.done.filter((d) => d.period === "morning").map((d) => d.name) ?? [];
  const evening = summary?.done.filter((d) => d.period === "evening").map((d) => d.name) ?? [];
  return (
    <div className={`space-y-1.5 ${compact ? "text-xs" : "text-sm"}`}>
      {summary?.note ? (
        <p className={`whitespace-pre-wrap break-words ${compact ? "line-clamp-4" : ""}`}>{summary.note}</p>
      ) : (
        <p className="text-muted">No note this day.</p>
      )}
      {morning.length > 0 && (
        <p className="text-muted">
          <span className="font-medium text-ink">Morning:</span> {morning.join(", ")}
        </p>
      )}
      {evening.length > 0 && (
        <p className="text-muted">
          <span className="font-medium text-ink">Evening:</span> {evening.join(", ")}
        </p>
      )}
      {summary && !morning.length && !evening.length && <p className="text-muted">No routine steps ticked.</p>}
    </div>
  );
}
