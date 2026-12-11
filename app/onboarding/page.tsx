"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { NewPasscodeFields, validateNewPasscode } from "@/components/passcode-fields";
import { ProfileFields, readProfileFields } from "@/components/profile-fields";
import { RecoveryCodePanel } from "@/components/recovery-code-panel";
import { Button, Card, CenteredPage, Notice, Spinner, errorMessage } from "@/components/ui";
import { createKeyBundle, generateRecoveryCode } from "@/lib/crypto/keys";
import { saveKey } from "@/lib/crypto/keystore";
import { saveKeyRecord, updateProfile } from "@/lib/data";
import { getSupabase } from "@/lib/supabase/client";
import { useAccount } from "@/lib/use-account";

type Step =
  | { name: "profile" }
  | { name: "passcode"; details: ReturnType<typeof readProfileFields> }
  | { name: "recovery"; details: ReturnType<typeof readProfileFields>; passcode: string; remember: boolean; code: string };

export default function OnboardingPage() {
  const router = useRouter();
  const { account, error: loadError } = useAccount();
  const [step, setStep] = useState<Step>({ name: "profile" });
  const [draft, setDraft] = useState<ReturnType<typeof readProfileFields> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (account?.profile.onboarded_at) router.replace("/today");
  }, [account, router]);

  if (loadError) return <CenteredPage><Notice tone="error">{errorMessage(loadError)}</Notice></CenteredPage>;
  if (!account || account.profile.onboarded_at) return <Spinner />;

  const { user, profile } = account;
  const detectedZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  function onProfile(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const details = readProfileFields(new FormData(e.currentTarget));
    if (!details.display_name) return setError("Please tell us your name.");
    setError(null);
    setDraft(details);
    setStep({ name: "passcode", details });
  }

  function onPasscode(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (step.name !== "passcode") return;
    const form = new FormData(e.currentTarget);
    const result = validateNewPasscode(form);
    if ("problem" in result) return setError(result.problem);
    setError(null);
    setStep({
      name: "recovery",
      details: step.details,
      passcode: result.passcode,
      remember: form.get("remember") === "on",
      code: generateRecoveryCode(),
    });
  }

  async function finish() {
    if (step.name !== "recovery") return;
    setBusy(true);
    setError(null);
    try {
      const sb = getSupabase();
      const { photoKey, record } = await createKeyBundle(step.passcode, step.code);
      await saveKeyRecord(sb, user.id, record);
      await saveKey(user.id, record.keyVersion, photoKey, step.remember);
      await updateProfile(sb, user.id, { ...step.details, onboarded_at: new Date().toISOString() });
      router.replace("/today");
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  const stepNumber = { profile: 1, passcode: 2, recovery: 3 }[step.name];

  return (
    <CenteredPage>
      <Card>
        <p className="text-sm font-medium uppercase tracking-wide text-muted">Step {stepNumber} of 3</p>

        {step.name === "profile" && (
          <>
            <h1 className="mt-2 text-3xl font-bold">Let&apos;s set up your journal</h1>
            <form onSubmit={onProfile} className="mt-6 space-y-6">
              <ProfileFields
                defaults={
                  draft ?? {
                    display_name: profile.display_name,
                    timezone: profile.timezone === "UTC" ? detectedZone : profile.timezone,
                    unlock_day: profile.unlock_day,
                    reminder_time: profile.reminder_time,
                  }
                }
              />
              {error && <Notice tone="error">{error}</Notice>}
              <Button type="submit" className="w-full">Continue</Button>
            </form>
          </>
        )}

        {step.name === "passcode" && (
          <>
            <h1 className="mt-2 text-3xl font-bold">Lock your photos</h1>
            <p className="mt-3 text-muted">
              Your photos and notes are encrypted on this device before they&apos;re uploaded. This passcode unlocks
              them. We never see it, so we can&apos;t see your photos either.
            </p>
            <form onSubmit={onPasscode} className="mt-6 space-y-5">
              <NewPasscodeFields />
              <label className="flex items-start gap-3">
                <input type="checkbox" name="remember" defaultChecked className="mt-1 h-4 w-4 accent-accent" />
                <span>
                  Remember on this device
                  <span className="block text-sm text-muted">Untick on a shared computer.</span>
                </span>
              </label>
              {error && <Notice tone="error">{error}</Notice>}
              <div className="flex gap-3">
                <Button variant="secondary" type="button" onClick={() => { setError(null); setStep({ name: "profile" }); }}>
                  Back
                </Button>
                <Button type="submit" className="flex-1">Continue</Button>
              </div>
            </form>
          </>
        )}

        {step.name === "recovery" && (
          <>
            <h1 className="mt-2 text-3xl font-bold">Save your recovery code</h1>
            <p className="mt-3 mb-6 text-muted">
              If you ever forget your photo passcode, this code lets you set a new one.
            </p>
            {error && <div className="mb-4"><Notice tone="error">{error}</Notice></div>}
            <RecoveryCodePanel code={step.code} onConfirmed={finish} busy={busy} confirmLabel="Finish setup" />
          </>
        )}
      </Card>
    </CenteredPage>
  );
}
