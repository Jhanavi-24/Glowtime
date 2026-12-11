"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { NewPasscodeFields, validateNewPasscode } from "@/components/passcode-fields";
import { Button, Card, Field, Notice, Spinner, errorMessage } from "@/components/ui";
import {
  isWellFormedRecoveryCode,
  rewrapWithNewPasscode,
  unlockWithPasscode,
  WrongSecretError,
  type WrappedKeyRecord,
} from "@/lib/crypto/keys";
import { saveKey } from "@/lib/crypto/keystore";
import { getLatestKeyRecord, saveKeyRecord, startOverWithoutPhotos } from "@/lib/data";
import { safeNext } from "@/lib/safe-next";
import { getSupabase } from "@/lib/supabase/client";
import { useAccount } from "@/lib/use-account";

const START_OVER_PHRASE = "START OVER";

export function UnlockForm() {
  const router = useRouter();
  const next = safeNext(useSearchParams().get("next"));
  const { account, error: loadError } = useAccount();
  const [record, setRecord] = useState<WrappedKeyRecord | null>(null);
  const [mode, setMode] = useState<"passcode" | "recovery" | "start-over">("passcode");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!account) return;
    if (!account.profile.onboarded_at) return router.replace("/onboarding");
    getLatestKeyRecord(getSupabase(), account.user.id)
      .then((r) => (r ? setRecord(r) : router.replace("/onboarding")))
      .catch((err) => setError(errorMessage(err)));
  }, [account, router]);

  if (loadError) return <Notice tone="error">{errorMessage(loadError)}</Notice>;
  if (!account || !record) return error ? <Notice tone="error">{error}</Notice> : <Spinner />;
  const userId = account.user.id;

  function switchTo(m: typeof mode) {
    setError(null);
    setMode(m);
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof WrongSecretError ? err.message : errorMessage(err));
      setBusy(false);
    }
  }

  function onPasscode(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    run(async () => {
      const key = await unlockWithPasscode(record!, String(form.get("current") ?? ""));
      await saveKey(userId, record!.keyVersion, key, form.get("remember") === "on");
      router.replace(next);
    });
  }

  function onRecovery(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const code = String(form.get("recovery") ?? "");
    if (!isWellFormedRecoveryCode(code)) return setError("That doesn't look like a recovery code. It has 25 letters and numbers.");
    const result = validateNewPasscode(form);
    if ("problem" in result) return setError(result.problem);
    run(async () => {
      const updated = await rewrapWithNewPasscode(record!, { recoveryCode: code }, result.passcode);
      await saveKeyRecord(getSupabase(), userId, updated.record);
      await saveKey(userId, updated.record.keyVersion, updated.photoKey, form.get("remember") === "on");
      router.replace(next);
    });
  }

  function onStartOver(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const typed = String(new FormData(e.currentTarget).get("confirm") ?? "").trim().toUpperCase();
    if (typed !== START_OVER_PHRASE) return setError(`Type ${START_OVER_PHRASE} to confirm.`);
    run(async () => {
      await startOverWithoutPhotos(getSupabase(), userId);
      router.replace("/onboarding");
    });
  }

  const remember = (
    <label className="flex items-start gap-3">
      <input type="checkbox" name="remember" defaultChecked className="mt-1 h-4 w-4 accent-accent" />
      <span>
        Remember on this device
        <span className="block text-sm text-muted">Untick on a shared computer.</span>
      </span>
    </label>
  );

  return (
    <Card>
      {mode === "passcode" && (
        <>
          <h1 className="text-3xl font-bold">Unlock your photos</h1>
          <p className="mt-3 text-muted">Enter your photo passcode to see your journal on this device.</p>
          <form onSubmit={onPasscode} className="mt-6 space-y-5">
            <Field label="Photo passcode" name="current" type="password" autoComplete="current-password" required autoFocus />
            {remember}
            {error && <Notice tone="error">{error}</Notice>}
            <Button type="submit" className="w-full" busy={busy}>Unlock</Button>
          </form>
          <p className="mt-6 text-center">
            <Button variant="ghost" type="button" onClick={() => switchTo("recovery")}>
              Forgot your passcode? Use your recovery code
            </Button>
          </p>
        </>
      )}

      {mode === "recovery" && (
        <>
          <h1 className="text-3xl font-bold">Use your recovery code</h1>
          <p className="mt-3 text-muted">Enter the code you saved when you set up Glowlog, then choose a new passcode.</p>
          <form onSubmit={onRecovery} className="mt-6 space-y-5">
            <Field label="Recovery code" name="recovery" autoComplete="off" spellCheck={false} placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXX" required />
            <NewPasscodeFields label="New photo passcode" />
            {remember}
            {error && <Notice tone="error">{error}</Notice>}
            <Button type="submit" className="w-full" busy={busy}>Set new passcode</Button>
          </form>
          <div className="mt-6 flex flex-col items-center gap-3">
            <Button variant="ghost" type="button" onClick={() => switchTo("passcode")}>Back to passcode</Button>
            <Button variant="ghost" type="button" onClick={() => switchTo("start-over")}>
              I&apos;ve lost both my passcode and recovery code
            </Button>
          </div>
        </>
      )}

      {mode === "start-over" && (
        <>
          <h1 className="text-3xl font-bold">Start over</h1>
          <div className="mt-4 space-y-3 text-muted">
            <p>
              Your photos and notes are encrypted, and only your passcode or recovery code can unlock them. Without
              either, nobody can open them, including us.
            </p>
            <p>
              Starting over <strong className="text-ink">permanently deletes</strong> your photos and notes, and you set
              up a new passcode. Your account and routine are kept.
            </p>
          </div>
          <form onSubmit={onStartOver} className="mt-6 space-y-5">
            <Field label={`Type ${START_OVER_PHRASE} to confirm`} name="confirm" autoComplete="off" required />
            {error && <Notice tone="error">{error}</Notice>}
            <Button type="submit" variant="danger" className="w-full" busy={busy}>Delete photos and start over</Button>
          </form>
          <p className="mt-6 text-center">
            <Button variant="ghost" type="button" onClick={() => switchTo("recovery")}>Back</Button>
          </p>
        </>
      )}
    </Card>
  );
}
