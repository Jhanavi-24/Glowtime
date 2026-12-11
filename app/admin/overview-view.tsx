"use client";

import { useEffect, useState, useTransition } from "react";
import { Button, Card, Notice, Spinner } from "@/components/ui";
import { adminErrorMessage, percent, type ActionResult, type AdminMetrics } from "@/lib/admin";
import { getSupabase } from "@/lib/supabase/client";
import { sendTestReminder } from "./actions";

export function OverviewView() {
  const [metrics, setMetrics] = useState<AdminMetrics | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getSupabase()
      .rpc("admin_metrics")
      .single<AdminMetrics>()
      .then(({ data, error }) => {
        if (error) setError(adminErrorMessage(error));
        else setMetrics(data);
      });
  }, []);

  if (error) return <Notice tone="error">{error}</Notice>;
  if (!metrics) return <Spinner />;

  const m = metrics;
  const stats = [
    { label: "Users", value: m.total_users, note: `+${m.new_users_7d} this week`, tone: "bg-sky/15" },
    { label: "Active this week", value: m.active_users_7d, note: "saved a photo in the last 7 days", tone: "bg-sun/25" },
    { label: "Photos today", value: m.photos_today, note: `${m.photos_total} in total`, tone: "bg-peach/20" },
    {
      label: "Reached before & after",
      value: percent(m.reached_unlock, m.users_with_photos),
      note: `${m.reached_unlock} of ${m.users_with_photos} users with photos`,
      tone: "bg-coral/15",
    },
    { label: "Finished setup", value: percent(m.onboarded_users, m.total_users), note: `${m.onboarded_users} of ${m.total_users} users`, tone: "bg-accent-soft" },
    { label: "Disabled accounts", value: m.disabled_users, note: "can't sign in", tone: "bg-line/50" },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-3xl font-bold">Overview</h1>
        <p className="text-muted">How Glowlog is being used. Counts only.</p>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        {stats.map((s) => (
          <Card key={s.label} className={`${s.tone} space-y-1`}>
            <p className="text-sm text-muted">{s.label}</p>
            <p className="text-3xl font-bold">{s.value}</p>
            <p className="text-xs text-muted">{s.note}</p>
          </Card>
        ))}
      </div>
      <TestReminder />
      <Notice>
        Photos and skin notes are encrypted on each person&apos;s device. The admin panel can&apos;t
        show them and has no way to open them.
      </Notice>
    </div>
  );
}

function TestReminder() {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ActionResult | null>(null);
  return (
    <Card className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <p className="font-medium">Daily reminder emails</p>
        <p className="text-sm text-muted">Send yourself the reminder email to check the email setup.</p>
      </div>
      <Button
        variant="secondary"
        busy={pending}
        onClick={() => start(async () => setResult(await sendTestReminder()))}
        className="px-4 py-2"
      >
        Send me a test reminder
      </Button>
      {result && (
        <div className="w-full">
          <Notice tone={result.ok ? "success" : "error"}>{result.ok ? result.message : result.error}</Notice>
        </div>
      )}
    </Card>
  );
}
