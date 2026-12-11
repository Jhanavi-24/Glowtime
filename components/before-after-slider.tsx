"use client";

import { useState } from "react";

type Props = {
  beforeUrl: string | null;
  afterUrl: string | null;
  beforeLabel: string;
  afterLabel: string;
};

/**
 * Two photos stacked in the same frame; drag (or use the arrow keys) to reveal
 * more of one or the other. The control is a native range input, so it works
 * with touch, mouse, keyboard and screen readers.
 */
export function BeforeAfterSlider({ beforeUrl, afterUrl, beforeLabel, afterLabel }: Props) {
  const [split, setSplit] = useState(50);
  const ready = beforeUrl && afterUrl;

  return (
    <div className="relative mx-auto aspect-[4/5] w-full max-w-md select-none overflow-hidden rounded-2xl border border-line bg-accent-soft">
      {ready ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- local decrypted object URL */}
          <img src={afterUrl} alt={afterLabel} className="absolute inset-0 h-full w-full object-cover" draggable={false} />
          {/* eslint-disable-next-line @next/next/no-img-element -- local decrypted object URL */}
          <img
            src={beforeUrl}
            alt={beforeLabel}
            className="absolute inset-0 h-full w-full object-cover"
            style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}
            draggable={false}
          />
          <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow" style={{ left: `${split}%` }}>
            <div className="absolute left-1/2 top-1/2 grid h-10 w-10 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white text-accent shadow-lg">
              ⟷
            </div>
          </div>
          <span className="pointer-events-none absolute left-3 top-3 rounded-full bg-ink/60 px-3 py-1 text-sm text-cream">
            {beforeLabel}
          </span>
          <span className="pointer-events-none absolute right-3 top-3 rounded-full bg-ink/60 px-3 py-1 text-sm text-cream">
            {afterLabel}
          </span>
          <input
            type="range"
            min={0}
            max={100}
            step={0.5}
            value={split}
            onChange={(e) => setSplit(Number(e.target.value))}
            aria-label={`Slide between ${beforeLabel} and ${afterLabel}`}
            className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0"
          />
        </>
      ) : (
        <p className="absolute inset-0 grid place-items-center text-muted">Decrypting photos…</p>
      )}
    </div>
  );
}
