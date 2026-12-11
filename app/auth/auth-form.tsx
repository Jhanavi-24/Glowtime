"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button, Card, Field, Notice, errorMessage } from "@/components/ui";
import { safeNext } from "@/lib/safe-next";
import { getSupabase } from "@/lib/supabase/client";

const MIN_PASSWORD = 8;

export function AuthForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(
    params.get("error") === "link" ? "That link has expired or was already used. Please try again." : null,
  );
  const [checkEmail, setCheckEmail] = useState(false);

  const callbackUrl = (to: string) =>
    `${window.location.origin}/auth/callback?next=${encodeURIComponent(to)}`;

  async function signInWithGoogle() {
    setError(null);
    const { error } = await getSupabase().auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: callbackUrl(next) },
    });
    if (error) setError(errorMessage(error));
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const form = new FormData(e.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    const name = String(form.get("name") ?? "").trim();
    const sb = getSupabase();

    setBusy(true);
    try {
      if (mode === "signin") {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
        router.replace(next);
        router.refresh();
      } else {
        if (password.length < MIN_PASSWORD) throw new Error(`Use a password of at least ${MIN_PASSWORD} characters.`);
        const { error } = await sb.auth.signUp({
          email,
          password,
          options: { data: { display_name: name }, emailRedirectTo: callbackUrl("/onboarding") },
        });
        if (error) throw error;
        setCheckEmail(true);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (checkEmail) {
    return (
      <Card>
        <h1 className="text-3xl font-bold">Check your email</h1>
        <p className="mt-3 text-muted">
          We sent you a link to confirm your address. Open it on this device to finish setting up Glowlog.
        </p>
        <Button variant="ghost" className="mt-6" onClick={() => { setCheckEmail(false); setMode("signin"); }}>
          Back to sign in
        </Button>
      </Card>
    );
  }

  const signingUp = mode === "signup";
  return (
    <Card>
      <h1 className="text-4xl font-bold">{signingUp ? "Create your account" : "Welcome back"}</h1>
      <p className="mt-2 text-muted">Your photos are private. Only you can see them.</p>

      <div className="mt-8">
        <Button variant="secondary" className="w-full" onClick={signInWithGoogle} type="button">
          <GoogleIcon /> Continue with Google
        </Button>
      </div>

      <div className="my-6 flex items-center gap-4 text-sm text-muted">
        <span className="h-px flex-1 bg-line" /> or with email <span className="h-px flex-1 bg-line" />
      </div>

      <form onSubmit={onSubmit} className="space-y-5">
        {signingUp && <Field label="Your name" name="name" autoComplete="given-name" required maxLength={60} />}
        <Field label="Email" name="email" type="email" autoComplete="email" required />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete={signingUp ? "new-password" : "current-password"}
          required
          minLength={signingUp ? MIN_PASSWORD : undefined}
          aside={
            !signingUp && (
              <Link href="/auth/forgot" className="text-sm text-accent underline underline-offset-4">
                Forgot password?
              </Link>
            )
          }
        />
        {error && <Notice tone="error">{error}</Notice>}
        <Button type="submit" className="w-full" busy={busy}>
          {signingUp ? "Create account" : "Sign in"}
        </Button>
      </form>

      <p className="mt-6 text-center">
        {signingUp ? "Already have an account? " : "New here? "}
        <Button variant="ghost" type="button" onClick={() => { setMode(signingUp ? "signin" : "signup"); setError(null); }}>
          {signingUp ? "Sign in" : "Create an account"}
        </Button>
      </p>
    </Card>
  );
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 48 48" className="h-5 w-5" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}
