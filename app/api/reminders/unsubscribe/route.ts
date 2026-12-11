import { UUID_RE } from "@/lib/admin";
import { verifyUnsubscribeToken } from "@/lib/email/reminder";
import { getServiceClient, serviceKeyConfigured } from "@/lib/supabase/admin";

// "Turn off reminders" link from the email. Works without signing in: the link
// carries a signature only our server can make. Opening the link (GET) shows a
// button; only the POST changes anything, so email scanners that pre-open
// links can't switch reminders off by accident. Mail apps' own one-click
// "Unsubscribe" button POSTs here directly (List-Unsubscribe-Post).

function page(title: string, body: string, status = 200) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title} · Glowlog</title></head>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#fffbf3;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1f3a47">
<main style="max-width:420px;margin:24px;padding:28px;background:#fff;border:1px solid #efe4d3;border-radius:16px">
<p style="font-size:22px;font-weight:700;margin:0 0 16px">Glowlog</p><h1 style="font-size:20px;margin:0 0 8px">${title}</h1>${body}</main></body></html>`;
  return new Response(html, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

function check(url: URL): { userId: string; token: string } | null {
  const userId = url.searchParams.get("u") ?? "";
  const token = url.searchParams.get("t") ?? "";
  const secret = process.env.CRON_SECRET ?? "";
  if (!secret || !UUID_RE.test(userId) || !verifyUnsubscribeToken(secret, userId, token)) return null;
  return { userId, token };
}

const invalid = () =>
  page("This link doesn't work", `<p style="color:#5b6e77">It may be incomplete. You can also turn reminders off in Glowlog → Settings.</p>`, 400);

export async function GET(request: Request) {
  const url = new URL(request.url);
  const ok = check(url);
  if (!ok) return invalid();
  const action = `/api/reminders/unsubscribe?u=${ok.userId}&t=${encodeURIComponent(ok.token)}`;
  return page(
    "Turn off daily reminders?",
    `<p style="color:#5b6e77;margin:0 0 20px">You'll stop getting the daily photo email. You can turn it back on any time in Settings.</p>
<form method="post" action="${action}"><button style="background:#357590;color:#fff;border:0;border-radius:12px;padding:12px 22px;font-size:16px;font-weight:600;cursor:pointer">Turn off reminders</button></form>`,
  );
}

export async function POST(request: Request) {
  const ok = check(new URL(request.url));
  if (!ok) return invalid();
  if (!serviceKeyConfigured()) return page("Something went wrong", "<p>Please try again later.</p>", 503);
  const { error } = await getServiceClient().from("profiles").update({ reminder_time: null }).eq("id", ok.userId);
  if (error) {
    console.error("[unsubscribe]", error);
    return page("Something went wrong", "<p>Please try again later.</p>", 500);
  }
  return page("Reminders turned off", `<p style="color:#5b6e77">You won't get daily photo emails any more. Turn them back on any time in Settings.</p>`);
}
