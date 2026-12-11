"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, use, useEffect, useState, type ReactNode } from "react";
import { TestClockBar } from "@/components/test-clock-bar";
import { Logo, Notice, Spinner, errorMessage } from "@/components/ui";
import { clearKeys, loadKey } from "@/lib/crypto/keystore";
import { getSupabase } from "@/lib/supabase/client";
import { useAccount, type Account } from "@/lib/use-account";

type AppContextValue = Account & {
  photoKey: CryptoKey;
  keyVersion: number;
  reload: () => Promise<void>;
};

const AppContext = createContext<AppContextValue | null>(null);

/** Signed-in, onboarded, unlocked: everything a journal page needs. */
export function useApp(): AppContextValue {
  const value = use(AppContext);
  if (!value) throw new Error("useApp must be used inside the app shell");
  return value;
}

const NAV = [
  { href: "/today", label: "Today" },
  { href: "/progress", label: "Progress" },
  { href: "/routine", label: "My routine" },
  { href: "/settings", label: "Settings" },
];

export async function signOut() {
  await getSupabase().auth.signOut();
  await clearKeys();
  // A full reload (not router.push) so no decrypted data or key survives in memory.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign("/auth");
}

export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { account, error, reload } = useAccount();
  const [key, setKey] = useState<{ key: CryptoKey; keyVersion: number } | null>(null);

  useEffect(() => {
    if (!account) return;
    if (!account.profile.onboarded_at) {
      router.replace("/onboarding");
      return;
    }
    loadKey(account.user.id).then((stored) => {
      if (stored) setKey(stored);
      else router.replace(`/unlock?next=${encodeURIComponent(window.location.pathname)}`);
    });
  }, [account, router]);

  return (
    <>
      <header className="border-b border-line bg-card/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-8">
          <Link href="/today"><Logo /></Link>
          <nav className="order-3 flex w-full gap-1 overflow-x-auto sm:order-none sm:w-auto">
            {NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={`whitespace-nowrap rounded-full px-4 py-2 ${
                  pathname === item.href ? "bg-accent-soft font-medium" : "text-muted hover:text-ink"
                }`}
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <button onClick={signOut} className="text-muted hover:text-ink">Sign out</button>
        </div>
      </header>
      {process.env.NODE_ENV === "development" && account && <TestClockBar userId={account.user.id} timezone={account.profile.timezone} />}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-8">
        {error ? (
          <Notice tone="error">{errorMessage(error)}</Notice>
        ) : account && key ? (
          <AppContext value={{ ...account, photoKey: key.key, keyVersion: key.keyVersion, reload }}>
            {children}
          </AppContext>
        ) : (
          <Spinner />
        )}
      </main>
    </>
  );
}
