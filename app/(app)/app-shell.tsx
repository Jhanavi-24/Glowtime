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

// Small line icons for the phone tab bar (24×24 viewBox).
const ICONS = {
  today: <><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></>,
  progress: <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>,
  routine: <><path d="M9 6h11M9 12h11M9 18h11" /><path d="m3.5 6 1 1 2-2M3.5 12l1 1 2-2M3.5 18l1 1 2-2" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1" /></>,
};

const NAV = [
  { href: "/today", label: "Today", icon: ICONS.today },
  { href: "/progress", label: "Progress", icon: ICONS.progress },
  { href: "/routine", label: "My routine", short: "Routine", icon: ICONS.routine },
  { href: "/settings", label: "Settings", icon: ICONS.settings },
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
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    if (!account) return;
    if (!account.profile.onboarded_at) {
      router.replace("/onboarding");
      return;
    }
    getSupabase()
      .rpc("is_admin")
      .then(({ data }) => setIsAdmin(data === true));
    loadKey(account.user.id).then((stored) => {
      if (stored) setKey(stored);
      else router.replace(`/unlock?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
    });
  }, [account, router]);

  return (
    <>
      <header className="border-b border-line bg-card/80 pt-[env(safe-area-inset-top)] backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-8 sm:py-4">
          <Link href="/today"><Logo /></Link>
          {/* Desktop and tablet: links in the header. Phones use the tab bar at the bottom. */}
          <nav className="hidden gap-1 sm:flex">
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
          <div className="flex items-center gap-4">
            {isAdmin && (
              <Link href="/admin" className="rounded-full bg-sun/40 px-3 py-1 text-sm font-medium hover:bg-sun/60">
                Admin
              </Link>
            )}
            <button onClick={signOut} className="text-sm text-muted hover:text-ink sm:text-base">Sign out</button>
          </div>
        </div>
      </header>
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur sm:hidden"
      >
        <div className="grid grid-cols-4">
          {NAV.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`flex flex-col items-center gap-1 py-2.5 text-xs ${active ? "font-medium text-accent" : "text-muted"}`}
              >
                <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  {item.icon}
                </svg>
                {item.short ?? item.label}
              </Link>
            );
          })}
        </div>
      </nav>
      {process.env.NODE_ENV === "development" && account && <TestClockBar userId={account.user.id} timezone={account.profile.timezone} />}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-28 pt-5 sm:px-8 sm:pb-8 sm:pt-6">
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
