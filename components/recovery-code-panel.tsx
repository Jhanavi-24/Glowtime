"use client";

import { useState } from "react";
import { Button } from "./ui";

/** Shows a recovery code once, with ways to keep it, and a "saved it" confirmation. */
export function RecoveryCodePanel({
  code,
  onConfirmed,
  confirmLabel = "Continue",
  busy,
}: {
  code: string;
  onConfirmed: () => void;
  confirmLabel?: string;
  busy?: boolean;
}) {
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);

  const fileText =
    `Glowlog recovery code\n\n${code}\n\n` +
    "Use this if you forget your photo passcode. Keep it somewhere safe and private.\n" +
    "Without your passcode or this code, nobody (not even Glowlog) can unlock your photos.\n";

  function download() {
    const url = URL.createObjectURL(new Blob([fileText], { type: "text/plain" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "glowlog-recovery-code.txt" });
    a.click();
    URL.revokeObjectURL(url);
  }

  async function copy() {
    await navigator.clipboard.writeText(code);
    setCopied(true);
  }

  return (
    <div className="space-y-5">
      <p
        className="select-all rounded-2xl border-2 border-dashed border-accent/40 bg-white px-4 py-5 text-center font-mono text-lg tracking-wider break-all"
        aria-label="Your recovery code"
      >
        {code}
      </p>
      <div className="flex flex-wrap gap-3">
        <Button variant="secondary" type="button" onClick={download}>Download</Button>
        <Button variant="secondary" type="button" onClick={copy}>{copied ? "Copied" : "Copy"}</Button>
        <Button variant="secondary" type="button" onClick={() => window.print()}>Print</Button>
      </div>
      <p className="text-sm text-muted">
        This is the only time we can show it. If you forget your passcode <em>and</em> lose this code, your photos
        can&apos;t be recovered by anyone, including us.
      </p>
      <label className="flex items-start gap-3">
        <input
          type="checkbox"
          className="mt-1 h-4 w-4 accent-accent"
          checked={saved}
          onChange={(e) => setSaved(e.target.checked)}
        />
        <span>I&apos;ve saved my recovery code somewhere safe.</span>
      </label>
      <Button className="w-full" disabled={!saved} busy={busy} onClick={onConfirmed} type="button">
        {confirmLabel}
      </Button>
    </div>
  );
}
