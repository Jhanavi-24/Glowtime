"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Button, Card, CenteredPage, Field, Notice, errorMessage } from "@/components/ui";
import { getSupabase } from "@/lib/supabase/client";

export default function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const email = String(new FormData(e.currentTarget).get("email") ?? "").trim();
    const { error } = await getSupabase().auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/auth/callback?next=/auth/reset`,
    });
    setBusy(false);
    if (error) setError(errorMessage(error));
    else setSent(true);
  }

  return (
    <CenteredPage>
      <Card>
        <h1 className="text-3xl font-bold">Reset your password</h1>
        {sent ? (
          <p className="mt-4 text-muted">If that email has an account, a reset link is on its way.</p>
        ) : (
          <form onSubmit={onSubmit} className="mt-6 space-y-5">
            <Field label="Email" name="email" type="email" autoComplete="email" required />
            {error && <Notice tone="error">{error}</Notice>}
            <Button type="submit" className="w-full" busy={busy}>
              Send reset link
            </Button>
          </form>
        )}
        <div className="mt-6">
        <Notice>
          Resetting your password gets you back into your account. Your photos stay locked with your{" "}
          <strong>photo passcode</strong>, which doesn&apos;t change.
        </Notice>
        </div>
        <p className="mt-6 text-center">
          <Link href="/auth" className="text-accent underline underline-offset-4">
            Back to sign in
          </Link>
        </p>
      </Card>
    </CenteredPage>
  );
}
