"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button, Card, CenteredPage, Field, Notice, errorMessage } from "@/components/ui";
import { getSupabase } from "@/lib/supabase/client";

export default function ResetPasswordPage() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const form = new FormData(e.currentTarget);
    const password = String(form.get("password") ?? "");
    if (password !== String(form.get("confirm") ?? "")) return setError("The passwords don't match.");
    if (password.length < 8) return setError("Use at least 8 characters.");

    setBusy(true);
    const { error } = await getSupabase().auth.updateUser({ password });
    setBusy(false);
    if (error) return setError(errorMessage(error));
    router.replace("/today");
  }

  return (
    <CenteredPage>
      <Card>
        <h1 className="text-3xl font-bold">Choose a new password</h1>
        <form onSubmit={onSubmit} className="mt-6 space-y-5">
          <Field label="New password" name="password" type="password" autoComplete="new-password" minLength={8} required />
          <Field label="Repeat it" name="confirm" type="password" autoComplete="new-password" required />
          {error && <Notice tone="error">{error}</Notice>}
          <Button type="submit" className="w-full" busy={busy}>
            Save password
          </Button>
        </form>
      </Card>
    </CenteredPage>
  );
}
