"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, use, useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Button, Card, CenteredPage, Field, Logo, Notice, Spinner, errorMessage } from "@/components/ui";
import { getSupabase } from "@/lib/supabase/client";
import { signOut } from "../(app)/app-shell";

// The admin panel needs: signed in, the 'admin' role, and two-step login
// (TOTP) verified this session. The database checks the same things again on
// every call (supabase/migrations/20261211000000_admin.sql); this screen is
// only the friendly front door. It never loads the photo key.

const AdminContext = createContext<{ userId: string } | null>(null);

export function useAdmin() {
  const value = use(AdminContext);
  if (!value) throw new Error("useAdmin must be used inside the admin shell");
  return value;
}

const NAV = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/users", label: "Users" },
  { href: "/admin/audit", label: "Audit log" },
];

type State =
  | { kind: "loading" }
  | { kind: "error"; error: unknown }
  | { kind: "not-admin" }
  | { kind: "mfa"; userId: string }
  | { kind: "ready"; userId: string };

export function AdminShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [state, setState] = useState<State>({ kind: "loading" });

  const load = useCallback(async () => {
    try {
      const sb = getSupabase();
      const { data } = await sb.auth.getUser();
      if (!data.user) {
        router.replace(`/auth?next=${encodeURIComponent(window.location.pathname)}`);
        return;
      }
      const { data: isAdmin, error } = await sb.rpc("is_admin");
      if (error) throw error;
      if (!isAdmin) {
        setState({ kind: "not-admin" });
        return;
      }
      const { data: aal, error: aalError } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aalError) throw aalError;
      setState({ kind: aal.currentLevel === "aal2" ? "ready" : "mfa", userId: data.user.id });
    } catch (error) {
      setState({ kind: "error", error });
    }
  }, [router]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading from an external system
    load();
  }, [load]);

  if (state.kind === "loading") return <Spinner />;
  if (state.kind === "error") {
    return (
      <CenteredPage>
        <Notice tone="error">{errorMessage(state.error)}</Notice>
      </CenteredPage>
    );
  }
  if (state.kind === "not-admin") {
    return (
      <CenteredPage>
        <Card className="space-y-4 text-center">
          <h1 className="text-xl font-bold">This area is for admins</h1>
          <p className="text-muted">Your account doesn&apos;t have admin access.</p>
          <Link href="/today" className="font-medium text-accent underline underline-offset-4">Back to Glowlog</Link>
        </Card>
      </CenteredPage>
    );
  }
  if (state.kind === "mfa") return <MfaGate onVerified={() => setState({ kind: "ready", userId: state.userId })} />;

  return (
    <>
      <header className="border-b border-line bg-card/80 pt-[env(safe-area-inset-top)] backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-8 sm:py-4">
          <Link href="/admin" className="flex items-center gap-2">
            <Logo />
            <span className="rounded-full bg-sun/40 px-2.5 py-0.5 text-xs font-semibold">Admin</span>
          </Link>
          <div className="flex items-center gap-4 text-sm sm:order-last">
            <Link href="/today" className="text-muted hover:text-ink">Back to app</Link>
            <button onClick={signOut} className="text-muted hover:text-ink">Sign out</button>
          </div>
          <nav aria-label="Admin" className="order-last flex w-full gap-1 overflow-x-auto sm:order-none sm:w-auto">
            {NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={`whitespace-nowrap rounded-full px-4 py-2 text-sm ${
                  pathname === item.href ? "bg-accent-soft font-medium" : "text-muted hover:text-ink"
                }`}
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-10 pt-5 sm:px-8 sm:pt-6">
        <AdminContext value={{ userId: state.userId }}>{children}</AdminContext>
      </main>
    </>
  );
}

// ---------------------------------------------------------------------------
// Two-step login: set up an authenticator app once, then enter its code each
// time the admin panel is opened in a new session.
// ---------------------------------------------------------------------------

type Mfa =
  | { kind: "loading" }
  | { kind: "verify"; factorId: string }
  | { kind: "setup" }
  | { kind: "enrolling"; factorId: string; qr: string; secret: string };

function MfaGate({ onVerified }: { onVerified: () => void }) {
  const [mfa, setMfa] = useState<Mfa>({ kind: "loading" });
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getSupabase()
      .auth.mfa.listFactors()
      .then(({ data, error }) => {
        if (error) throw error;
        const factor = data.totp[0]; // verified TOTP factors only
        setMfa(factor ? { kind: "verify", factorId: factor.id } : { kind: "setup" });
      })
      .catch((err) => setError(errorMessage(err)));
  }, []);

  async function startSetup() {
    setBusy(true);
    setError(null);
    try {
      const sb = getSupabase();
      // Clear any half-finished setup from an earlier visit.
      const { data: factors, error: listError } = await sb.auth.mfa.listFactors();
      if (listError) throw listError;
      for (const f of factors.all) {
        if (f.status === "unverified") await sb.auth.mfa.unenroll({ factorId: f.id });
      }
      const { data, error } = await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: "Glowlog admin" });
      if (error) throw error;
      setMfa({ kind: "enrolling", factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    if (mfa.kind !== "verify" && mfa.kind !== "enrolling") return;
    setBusy(true);
    setError(null);
    const { error } = await getSupabase().auth.mfa.challengeAndVerify({ factorId: mfa.factorId, code: code.trim() });
    setBusy(false);
    if (error) {
      setError(error.code === "mfa_verification_failed" ? "That code didn't work. Try the newest one." : errorMessage(error));
      setCode("");
      return;
    }
    onVerified();
  }

  const codeForm = (
    <form onSubmit={verify} className="space-y-4">
      <Field
        label="6-digit code"
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]{6}"
        maxLength={6}
        required
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
      />
      <Button type="submit" busy={busy} className="w-full">Verify</Button>
    </form>
  );

  return (
    <CenteredPage>
      <Card className="space-y-5">
        {mfa.kind === "loading" && !error && <p className="text-muted">Checking two-step login…</p>}

        {mfa.kind === "verify" && (
          <>
            <div className="space-y-1">
              <h1 className="text-xl font-bold">Two-step login</h1>
              <p className="text-muted">Enter the code from your authenticator app to open the admin panel.</p>
            </div>
            {codeForm}
          </>
        )}

        {mfa.kind === "setup" && (
          <>
            <div className="space-y-2">
              <h1 className="text-xl font-bold">Set up two-step login</h1>
              <p className="text-muted">
                The admin panel needs a second step after your password: a 6-digit code from an
                authenticator app such as Google Authenticator, Microsoft Authenticator, 1Password or Authy.
              </p>
              <p className="text-sm text-muted">
                Finishing setup signs you out on your other devices once. Your photos aren&apos;t affected.
              </p>
            </div>
            <Button onClick={startSetup} busy={busy} className="w-full">Set up two-step login</Button>
          </>
        )}

        {mfa.kind === "enrolling" && (
          <>
            <div className="space-y-1">
              <h1 className="text-xl font-bold">Scan this code</h1>
              <p className="text-muted">Open your authenticator app, add an account, and scan:</p>
            </div>
            <div className="flex justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element -- data: URL SVG from Supabase */}
              <img src={mfa.qr} alt="QR code for your authenticator app" className="h-48 w-48 rounded-xl border border-line bg-white p-2" />
            </div>
            <details className="text-sm">
              <summary className="cursor-pointer text-muted">Can&apos;t scan? Enter this key instead</summary>
              <code className="mt-2 block break-all rounded-lg bg-accent-soft px-3 py-2">{mfa.secret}</code>
            </details>
            <p className="text-muted">Then type the 6-digit code it shows:</p>
            {codeForm}
          </>
        )}

        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-between text-sm">
          <Link href="/today" className="text-muted hover:text-ink">Back to app</Link>
          <button onClick={signOut} className="text-muted hover:text-ink">Sign out</button>
        </div>
      </Card>
    </CenteredPage>
  );
}
