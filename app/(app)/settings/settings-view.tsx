"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { NewPasscodeFields, validateNewPasscode } from "@/components/passcode-fields";
import { ProfileFields, readProfileFields } from "@/components/profile-fields";
import { RecoveryCodePanel } from "@/components/recovery-code-panel";
import { Button, Card, Field, Notice, errorMessage } from "@/components/ui";
import {
  generateRecoveryCode,
  rewrapWithNewPasscode,
  rewrapWithNewRecoveryCode,
  unlockWithPasscode,
  WrongSecretError,
} from "@/lib/crypto/keys";
import { isRemembered, saveKey } from "@/lib/crypto/keystore";
import { getLatestKeyRecord, saveKeyRecord, updateProfile } from "@/lib/data";
import { getSupabase } from "@/lib/supabase/client";
import { DevBackfill } from "@/components/dev-backfill";
import { signOut, useApp } from "../app-shell";

type Status = { tone: "error" | "success"; text: string } | null;

function useAction() {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  async function run(action: () => Promise<string | void>) {
    setBusy(true);
    setStatus(null);
    try {
      const message = await action();
      if (message) setStatus({ tone: "success", text: message });
    } catch (err) {
      setStatus({ tone: "error", text: err instanceof WrongSecretError ? err.message : errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }
  return { busy, status, setStatus, run };
}

function Section({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <Card>
      <h2 className="text-xl font-bold">{title}</h2>
      {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      <div className="mt-4">{children}</div>
    </Card>
  );
}

export function SettingsView() {
  const { user, profile, photoKey, keyVersion } = useApp();
  return (
    <div className="space-y-5">
      <h1 className="text-3xl font-bold">Settings</h1>
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <ProfileSection />
        <div className="space-y-5">
          <ChangePasscodeSection />
          <RecoveryCodeSection />
          <Section title="This device">
            <Button variant="secondary" onClick={signOut}>Sign out and forget my photo key here</Button>
          </Section>
        </div>
      </div>
      {process.env.NODE_ENV === "development" && (
        <DevBackfill userId={user.id} timezone={profile.timezone} photoKey={photoKey} keyVersion={keyVersion} />
      )}
    </div>
  );
}

function ProfileSection() {
  const { user, profile, reload } = useApp();
  const { busy, status, run } = useAction();

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const details = readProfileFields(new FormData(e.currentTarget));
    run(async () => {
      if (!details.display_name) throw new Error("Please enter your name.");
      await updateProfile(getSupabase(), user.id, details);
      await reload();
      return "Saved.";
    });
  }

  return (
    <Section title="Your details">
      <form onSubmit={onSubmit} className="space-y-6">
        <ProfileFields defaults={profile} />
        {status && <Notice tone={status.tone}>{status.text}</Notice>}
        <Button type="submit" busy={busy}>Save changes</Button>
      </form>
    </Section>
  );
}

function ChangePasscodeSection() {
  const { user } = useApp();
  const { busy, status, setStatus, run } = useAction();

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formEl = e.currentTarget;
    const form = new FormData(formEl);
    const result = validateNewPasscode(form);
    if ("problem" in result) return setStatus({ tone: "error", text: result.problem });
    run(async () => {
      const sb = getSupabase();
      const record = await getLatestKeyRecord(sb, user.id);
      if (!record) throw new Error("No photo key found.");
      const updated = await rewrapWithNewPasscode(record, { passcode: String(form.get("current") ?? "") }, result.passcode);
      await saveKeyRecord(sb, user.id, updated.record);
      // Keep this device unlocked, with the same "remember" choice as before.
      const remembered = await isRemembered(user.id);
      await saveKey(user.id, updated.record.keyVersion, updated.photoKey, remembered);
      formEl.reset();
      return "Passcode changed. Your recovery code still works.";
    });
  }

  return (
    <Section title="Photo passcode" description="Changing it doesn't re-encrypt anything. Your photos stay exactly as they are.">
      <form onSubmit={onSubmit} className="space-y-5">
        <Field label="Current passcode" name="current" type="password" autoComplete="current-password" required />
        <NewPasscodeFields label="New passcode" />
        {status && <Notice tone={status.tone}>{status.text}</Notice>}
        <Button type="submit" busy={busy}>Change passcode</Button>
      </form>
    </Section>
  );
}

function RecoveryCodeSection() {
  const { user } = useApp();
  const { busy, status, setStatus, run } = useAction();
  const [pending, setPending] = useState<{ code: string; passcode: string } | null>(null);

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const passcode = String(new FormData(e.currentTarget).get("current") ?? "");
    run(async () => {
      // Check the passcode before showing a new code, so it isn't shown for nothing.
      const record = await getLatestKeyRecord(getSupabase(), user.id);
      if (!record) throw new Error("No photo key found.");
      await unlockWithPasscode(record, passcode);
      setPending({ code: generateRecoveryCode(), passcode });
    });
  }

  function confirm() {
    if (!pending) return;
    run(async () => {
      const sb = getSupabase();
      const record = await getLatestKeyRecord(sb, user.id);
      if (!record) throw new Error("No photo key found.");
      await saveKeyRecord(sb, user.id, await rewrapWithNewRecoveryCode(record, pending.passcode, pending.code));
      setPending(null);
      return "New recovery code saved. Your old one no longer works.";
    });
  }

  return (
    <Section
      title="Recovery code"
      description="Lost your recovery code? Make a new one. The old code stops working."
    >
      {pending ? (
        <>
          {status && <div className="mb-4"><Notice tone={status.tone}>{status.text}</Notice></div>}
          <RecoveryCodePanel code={pending.code} onConfirmed={confirm} busy={busy} confirmLabel="Use this new code" />
          <Button variant="ghost" className="mt-4" onClick={() => { setPending(null); setStatus(null); }}>
            Cancel and keep my old code
          </Button>
        </>
      ) : (
        <form onSubmit={onSubmit} className="space-y-5">
          <Field label="Current passcode" name="current" type="password" autoComplete="current-password" required />
          {status && <Notice tone={status.tone}>{status.text}</Notice>}
          <Button type="submit" busy={busy}>Make a new recovery code</Button>
        </form>
      )}
    </Section>
  );
}
