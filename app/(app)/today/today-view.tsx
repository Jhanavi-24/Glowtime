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
  const dateLabel = new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: profile.timezone,
  }).format(new Date());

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

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-muted">{dateLabel}</p>
          <h1 className="mt-1 text-4xl font-bold sm:text-5xl">
            Hi {profile.display_name}, it&apos;s day {status.today}
          </h1>
        </div>
        {status.streak > 0 && (
          <span className="rounded-full bg-accent-soft px-4 py-2 font-medium">
            {status.streak}-day streak
          </span>
        )}
      </div>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-medium">
            {status.beforeAfterUnlocked
              ? "Your before & after is ready on the Progress page"
              : `${status.daysUntilUnlock} ${status.daysUntilUnlock === 1 ? "day" : "days"} until your before & after`}
          </p>
          <p className="text-muted">
            Day {Math.min(status.today, profile.unlock_day)} of {profile.unlock_day}
          </p>
        </div>
        <div className="mt-4 h-2.5 rounded-full bg-accent-soft">
          <div
            className="h-full rounded-full bg-accent transition-all"
            style={{ width: `${Math.min(100, (status.today / profile.unlock_day) * 100)}%` }}
          />
        </div>
      </Card>

      <Card>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-3xl font-bold">Today&apos;s photo</h2>
          <p className="flex items-center gap-1.5 text-sm text-muted">
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
              <rect x="5" y="11" width="14" height="10" rx="2" />
              <path d="M8 11V7a4 4 0 0 1 8 0v4" />
            </svg>
            Encrypted on this device. Only you can see it.
          </p>
        </div>

        <div className="mt-6 grid gap-6 sm:grid-cols-[minmax(0,20rem)_1fr] sm:items-start">
          <PhotoFrame
            url={pending?.url ?? shown.url}
            loading={photos === null || shown.loading || processing}
            label={processing ? "Preparing photo…" : "Loading…"}
          />

          <div className="space-y-4">
            {pending ? (
              <>
                <p>
                  {todayPhoto
                    ? "Happy with this one? It will replace today's earlier photo."
                    : "Happy with this one? Save it as today's photo."}
                </p>
                <div className="flex flex-wrap gap-3">
                  <Button onClick={save} busy={saving}>Save photo</Button>
                  <Button
                    variant="secondary"
                    disabled={saving}
                    onClick={() => (pending.source === "camera" ? openCamera() : chooseFile())}
                  >
                    {pending.source === "camera" ? "Retake" : "Choose another"}
                  </Button>
                  <Button variant="secondary" disabled={saving} onClick={() => setPending(null)}>
                    Cancel
                  </Button>
                </div>
              </>
            ) : todayPhoto ? (
              <>
                <p>{justSaved ? "Saved. See you tomorrow!" : "You've taken today's photo."}</p>
                {shown.error && <Notice tone="error">{shown.error}</Notice>}
                <div className="flex flex-wrap gap-3">
                  <Button variant="secondary" onClick={openCamera}>Retake</Button>
                  <Button variant="secondary" onClick={chooseFile} disabled={processing}>Upload instead</Button>
                </div>
              </>
            ) : (
              <>
                <p>
                  {status.photoCount === 0
                    ? "This is your day 1 photo, the “before” you'll compare against. Face the camera in soft, even light with clean skin."
                    : "Take today's photo in the same spot and light as before."}
                </p>
                <div className="flex flex-wrap gap-3">
                  <Button onClick={openCamera} disabled={photos === null}>Take photo</Button>
                  <Button variant="secondary" onClick={chooseFile} disabled={photos === null || processing}>
                    Upload
                  </Button>
                </div>
              </>
            )}
            {error && <Notice tone="error">{error}</Notice>}
          </div>
        </div>

        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => onFileChosen(e.target.files?.[0])}
        />
      </Card>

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
