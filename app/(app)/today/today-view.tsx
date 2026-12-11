"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CameraCapture } from "@/components/camera-capture";
import { Button, Card, Notice, errorMessage } from "@/components/ui";
import { journeyStatus, todayIn } from "@/lib/journey";
import { processFile, type ProcessedPhoto } from "@/lib/photos/process";
import { listPhotos, savePhoto, type PhotoMeta } from "@/lib/photos/store";
import { useDecryptedPhoto } from "@/lib/photos/use-decrypted-photo";
import { getSupabase } from "@/lib/supabase/client";
import { useApp } from "../app-shell";
import { DayPanel } from "./day-panel";

const SMALL = "px-4 py-2 text-sm";

type Pending = { photo: ProcessedPhoto; url: string; source: "camera" | "upload" };

export function TodayView() {
  const { user, profile, photoKey, keyVersion } = useApp();
  const today = todayIn(profile.timezone);

  const [photos, setPhotos] = useState<PhotoMeta[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [processing, setProcessing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    setPhotos(await listPhotos(getSupabase(), user.id));
  }, [user.id]);

  useEffect(() => {
    let cancelled = false;
    listPhotos(getSupabase(), user.id).then(
      (list) => !cancelled && setPhotos(list),
      (err) => !cancelled && setError(errorMessage(err)),
    );
    return () => {
      cancelled = true;
    };
  }, [user.id]);

  // The reminder email links to /today?capture=1: open the camera straight away,
  // then tidy the address so a refresh doesn't reopen it.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("capture") !== "1") return;
    window.history.replaceState(null, "", window.location.pathname);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reacting to the URL once on arrival
    setCameraOpen(true);
  }, []);

  // Release the unencrypted preview from memory when it's replaced or the page closes.
  useEffect(() => {
    if (!pending) return;
    return () => URL.revokeObjectURL(pending.url);
  }, [pending]);

  const todayPhoto = photos?.find((p) => p.entryDate === today);
  const previousPhoto = photos?.filter((p) => p.entryDate < today).at(-1);
  const shown = useDecryptedPhoto(todayPhoto, "full", photoKey);
  const guide = useDecryptedPhoto(cameraOpen ? (todayPhoto ?? previousPhoto) : null, "full", photoKey);

  const status = journeyStatus(photos?.map((p) => p.entryDate) ?? [], profile.unlock_day, today);
  // Formatted from `today` (not the clock) so it follows the development test clock too.
  const dateLabel = new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(`${today}T00:00:00Z`));

  function stage(photo: ProcessedPhoto, source: Pending["source"]) {
    setError(null);
    setJustSaved(false);
    setPending({ photo, source, url: URL.createObjectURL(new Blob([photo.full], { type: photo.mimeType })) });
  }

  async function onFileChosen(file: File | undefined) {
    if (!file) return;
    setProcessing(true);
    setError(null);
    try {
      stage(await processFile(file), "upload");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setProcessing(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function save() {
    if (!pending) return;
    setSaving(true);
    setError(null);
    try {
      await savePhoto(getSupabase(), {
        userId: user.id,
        entryDate: today,
        key: photoKey,
        keyVersion,
        photo: pending.photo,
        source: pending.source,
      });
      await refresh();
      setPending(null);
      setJustSaved(true);
    } catch (err) {
      setError(`Your photo wasn't saved. ${errorMessage(err)}`);
    } finally {
      setSaving(false);
    }
  }

  const openCamera = () => {
    setError(null);
    setCameraOpen(true);
  };
  const chooseFile = () => fileInput.current?.click();

  const progress = Math.min(100, (status.today / profile.unlock_day) * 100);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-muted">{dateLabel}</p>
          <h1 className="mt-0.5 text-3xl font-bold">
            Hi {profile.display_name}, it&apos;s day {status.today}
          </h1>
        </div>
        <div className="flex min-w-64 flex-1 flex-col gap-2 sm:max-w-sm">
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="font-medium">
              {status.beforeAfterUnlocked
                ? "Before & after is ready on Progress"
                : `${status.daysUntilUnlock} ${status.daysUntilUnlock === 1 ? "day" : "days"} until your before & after`}
            </span>
            {status.streak > 0 && (
              <span className="shrink-0 rounded-full bg-sun px-2.5 py-0.5 text-xs font-medium text-ink">
                {status.streak}-day streak
              </span>
            )}
          </div>
          <div
            className="h-2 rounded-full bg-line"
            role="progressbar"
            aria-label={`Day ${Math.min(status.today, profile.unlock_day)} of ${profile.unlock_day}`}
            aria-valuenow={Math.round(progress)}
          >
            <div className="h-full rounded-full bg-gradient-to-r from-sun via-peach to-coral transition-all" style={{ width: `${progress}%` }} />
          </div>
        </div>
      </div>

      <div className="grid items-start gap-5 md:grid-cols-2 xl:grid-cols-3">
        <Card>
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-xl font-bold">Today&apos;s photo</h2>
            <p className="flex items-center gap-1 text-xs text-muted" title="Encrypted on this device. Only you can see it.">
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                <rect x="5" y="11" width="14" height="10" rx="2" />
                <path d="M8 11V7a4 4 0 0 1 8 0v4" />
              </svg>
              Only you can see it
            </p>
          </div>

          <div className="mx-auto mt-4 max-w-[17rem]">
            <PhotoFrame
              url={pending?.url ?? shown.url}
              loading={photos === null || shown.loading || processing}
              label={processing ? "Preparing photo…" : "Loading…"}
            />
          </div>

          <div className="mt-4 space-y-3 text-sm">
            {pending ? (
              <>
                <p>{todayPhoto ? "This will replace today's earlier photo." : "Happy with this one?"}</p>
                <div className="flex flex-wrap gap-2">
                  <Button className={SMALL} onClick={save} busy={saving}>Save photo</Button>
                  <Button
                    variant="secondary"
                    className={SMALL}
                    disabled={saving}
                    onClick={() => (pending.source === "camera" ? openCamera() : chooseFile())}
                  >
                    {pending.source === "camera" ? "Retake" : "Choose another"}
                  </Button>
                  <Button variant="secondary" className={SMALL} disabled={saving} onClick={() => setPending(null)}>
                    Cancel
                  </Button>
                </div>
              </>
            ) : todayPhoto ? (
              <>
                <p className="text-muted">{justSaved ? "Saved. See you tomorrow!" : "You've taken today's photo."}</p>
                {shown.error && <Notice tone="error">{shown.error}</Notice>}
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" className={SMALL} onClick={openCamera}>Retake</Button>
                  <Button variant="secondary" className={SMALL} onClick={chooseFile} disabled={processing}>
                    Upload instead
                  </Button>
                </div>
              </>
            ) : (
              <>
                <p className="text-muted">
                  {status.photoCount === 0
                    ? "Your day 1 “before” photo. Face the camera in soft, even light with clean skin."
                    : "Same spot and light as before."}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button className={SMALL} onClick={openCamera} disabled={photos === null}>Take photo</Button>
                  <Button variant="secondary" className={SMALL} onClick={chooseFile} disabled={photos === null || processing}>
                    Upload
                  </Button>
                </div>
              </>
            )}
            {error && <Notice tone="error">{error}</Notice>}
          </div>

          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => onFileChosen(e.target.files?.[0])}
          />
        </Card>

        <DayPanel userId={user.id} date={today} photoKey={photoKey} />
      </div>

      {cameraOpen && (
        <CameraCapture
          guideUrl={guide.url}
          onClose={() => setCameraOpen(false)}
          onCapture={(photo) => {
            setCameraOpen(false);
            stage(photo, "camera");
          }}
        />
      )}
    </div>
  );
}

function PhotoFrame({ url, loading, label }: { url: string | null; loading: boolean; label: string }) {
  return (
    <div className="relative aspect-[4/5] w-full overflow-hidden rounded-2xl border border-line bg-accent-soft">
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- local decrypted object URL, never a network image
        <img src={url} alt="Today's photo" className="h-full w-full object-cover" />
      ) : (
        <div className="absolute inset-0 grid place-items-center text-muted">
          {loading ? (
            label
          ) : (
            <svg viewBox="0 0 24 24" className="h-12 w-12 opacity-50" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
              <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
              <circle cx="12" cy="13" r="3.5" />
            </svg>
          )}
        </div>
      )}
    </div>
  );
}
