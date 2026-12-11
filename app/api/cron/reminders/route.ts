import { NextResponse } from "next/server";
import { bearerMatches } from "@/lib/email/reminder";
import { emailConfigured, sendReminder, siteUrlFrom } from "@/lib/email/send";
import { getServiceClient, serviceKeyConfigured } from "@/lib/supabase/admin";

// Called every 15 minutes by Supabase Cron (supabase/cron/reminders.sql) with
// "Authorization: Bearer <CRON_SECRET>". Emails everyone whose reminder is due.

export const maxDuration = 60;

const BATCH = 50; // per run; anyone left over is picked up 15 minutes later

type Due = {
  user_id: string;
  email: string;
  display_name: string;
  local_date: string;
  first_day: string | null;
  unlock_day: number;
};

export async function POST(request: Request) {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET ?? "")) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!emailConfigured() || !serviceKeyConfigured()) {
    return NextResponse.json({ error: "email or service key not configured" }, { status: 503 });
  }

  const service = getServiceClient();
  const { data, error } = await service.rpc("claim_due_reminders", { max_rows: BATCH });
  if (error) {
    console.error("[reminders] claim failed", error);
    return NextResponse.json({ error: "claim failed" }, { status: 500 });
  }

  const siteUrl = siteUrlFrom(request);
  let sent = 0;
  let failed = 0;
  for (const due of (data ?? []) as Due[]) {
    try {
      await sendReminder(siteUrl, {
        userId: due.user_id,
        email: due.email,
        name: due.display_name,
        localDate: due.local_date,
        firstDay: due.first_day,
        unlockDay: due.unlock_day,
      });
      sent++;
    } catch (err) {
      failed++;
      // Log the id only, never the address. Un-claim so the next run retries.
      console.error("[reminders] send failed for", due.user_id, err);
      await service.rpc("release_reminder", { target: due.user_id, claimed_on: due.local_date });
    }
  }
  return NextResponse.json({ due: data?.length ?? 0, sent, failed });
}
