"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui";
import { processSource, type ProcessedPhoto } from "@/lib/photos/process";

type Props = {
  /** Decrypted object URL of the previous photo, shown faintly to line up with. */
  guideUrl: string | null;
  onCapture: (photo: ProcessedPhoto) => void;
  onClose: () => void;
};

function cameraError(err: unknown): string {
  const name = err instanceof DOMException ? err.name : "";
  if (name === "NotAllowedError") {
    return "Camera access was blocked. Allow the camera in your browser's site settings, or upload a photo instead.";
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return "No camera was found on this device. You can upload a photo instead.";
  }
  if (name === "NotReadableError") {
    return "Your camera is being used by another app. Close it and try again.";
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    return "This browser can't open the camera here. You can upload a photo instead.";
  }
  return "Couldn't start the camera. You can upload a photo instead.";
}

export function CameraCapture({ guideUrl, onCapture, onClose }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showGuide, setShowGuide] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let cancelled = false;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("unsupported");
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: false,
        });
        if (cancelled) return;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        setReady(true);
      } catch (err) {
        if (!cancelled) setError(cameraError(err));
      }
    })();
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function capture() {
    const video = videoRef.current;
    if (!video) return;
    setBusy(true);
    try {
      onCapture(await processSource(video, video.videoWidth, video.videoHeight));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't take the photo.");
      setBusy(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Take today's photo"
      className="fixed inset-0 z-50 grid place-items-center bg-ink/80 p-4"
    >
      <div className="w-full max-w-md rounded-3xl bg-card p-5 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-2xl font-bold">Today&apos;s photo</h2>
          <button onClick={onClose} className="text-muted hover:text-ink" aria-label="Close camera">
            ✕
          </button>
        </div>

        {/* Same 4:5 frame as the saved photo, so what you see is what's kept. */}
        <div className="relative aspect-[4/5] overflow-hidden rounded-2xl bg-ink">
          {/* Mirrored like a mirror; the saved photo is the true (un-mirrored) view. */}
          <video
            ref={videoRef}
            playsInline
            muted
            className="h-full w-full -scale-x-100 object-cover"
          />
          {guideUrl && showGuide && ready && (
            // eslint-disable-next-line @next/next/no-img-element -- local decrypted object URL
            <img
              src={guideUrl}
              alt=""
              className="pointer-events-none absolute inset-0 h-full w-full -scale-x-100 object-cover opacity-30"
            />
          )}
          {ready && (
            <div
              aria-hidden
              className="pointer-events-none absolute left-1/2 top-[46%] h-[62%] w-[58%] -translate-x-1/2 -translate-y-1/2 rounded-[50%] border-2 border-dashed border-white/80"
            />
          )}
          {!ready && !error && (
            <p className="absolute inset-0 grid place-items-center text-cream/80">Starting camera…</p>
          )}
          {error && <p className="absolute inset-0 grid place-items-center p-6 text-center text-cream">{error}</p>}
        </div>

        <p className="mt-3 text-sm text-muted">
          Fit your face in the oval. Same spot, same light each day makes the before &amp; after much clearer.
        </p>
        {guideUrl && ready && (
          <label className="mt-2 flex items-center gap-2 text-sm text-muted">
            <input type="checkbox" checked={showGuide} onChange={(e) => setShowGuide(e.target.checked)} />
            Show my last photo to line up with
          </label>
        )}

        <div className="mt-5 flex gap-3">
          <Button variant="secondary" className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button className="flex-1" onClick={capture} disabled={!ready || !!error} busy={busy}>
            Take photo
          </Button>
        </div>
      </div>
    </div>
  );
}
