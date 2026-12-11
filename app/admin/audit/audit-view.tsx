"use client";

import { useEffect, useState } from "react";
import { Card, Notice, Spinner } from "@/components/ui";
import { actionLabel, adminErrorMessage, type AuditEntry } from "@/lib/admin";
import { getSupabase } from "@/lib/supabase/client";

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

export function AuditView() {
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getSupabase()
      .rpc("admin_audit_log", { max_rows: 200 })
      .then(({ data, error }) => {
        if (error) setError(adminErrorMessage(error));
        else setEntries((data ?? []) as AuditEntry[]);
      });
  }, []);

  if (error) return <Notice tone="error">{error}</Notice>;
  if (!entries) return <Spinner />;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-3xl font-bold">Audit log</h1>
        <p className="text-muted">Every admin action, newest first. Entries can&apos;t be edited or removed from the app.</p>
      </div>
      <Card className="p-0">
        {entries.length === 0 ? (
          <p className="p-5 text-muted">No admin actions yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {entries.map((e) => (
              <li key={e.id} className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-baseline sm:gap-4">
                <time className="shrink-0 text-sm text-muted sm:w-44" dateTime={e.created_at}>{when(e.created_at)}</time>
                <div className="min-w-0 flex-1">
                  <p>
                    <span className="font-medium">{actionLabel(e.action)}</span>
                    {" · "}
                    {e.target_email ?? (
                      <span className="text-muted">deleted account {e.target_id?.slice(0, 8)}</span>
                    )}
                    {typeof e.details.files_removed === "number" && (
                      <span className="text-muted"> · {e.details.files_removed} encrypted files removed</span>
                    )}
                  </p>
                  <p className="text-sm text-muted">by {e.actor_email ?? "a removed admin"}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
