import { createHmac, timingSafeEqual } from "node:crypto";

// Reminder email content and the signed one-click "turn off reminders" link.
// Pure functions (secret passed in) so they can be unit-tested. Server only:
// the secret never reaches the browser. Emails never contain photos or notes.

export type ReminderInput = {
  name: string;
  localDate: string; // YYYY-MM-DD in the person's timezone
  firstDay: string | null; // date of their first photo
  unlockDay: number; // 7, 15 or 30
  captureUrl: string;
  unsubscribeUrl: string;
};

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** "Day 6 of 15 · 9 days until your before & after" style progress line. */
export function progressLine(localDate: string, firstDay: string | null, unlockDay: number): string {
  if (!firstDay) return "Today's photo is your day 1 “before”.";
  const day = daysBetween(firstDay, localDate) + 1;
  const left = unlockDay - day;
  if (left > 1) return `Day ${day} of ${unlockDay} · ${left} days until your before & after.`;
  if (left === 1) return `Day ${day} of ${unlockDay} · your before & after opens tomorrow.`;
  if (left === 0) return `Day ${day}: today's photo opens your before & after!`;
  return `Day ${day}. Keep your streak going.`;
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function buildReminderEmail(input: ReminderInput) {
  const first = input.name.trim().split(/\s+/)[0];
  const greeting = first ? `Hi ${first},` : "Hi,";
  const line = progressLine(input.localDate, input.firstDay, input.unlockDay);
  const subject = "Time for today's Glowlog photo ☀️";

  const text = [
    greeting,
    "",
    "You haven't taken today's photo yet.",
    line,
    "",
    `Take today's photo: ${input.captureUrl}`,
    "",
    "—",
    `Don't want these emails? Turn off reminders: ${input.unsubscribeUrl}`,
  ].join("\n");

  const html = `<!doctype html>
<html><body style="margin:0;background:#fffbf3;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1f3a47">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border:1px solid #efe4d3;border-radius:16px;padding:28px">
        <tr><td style="font-size:22px;font-weight:700;padding-bottom:16px">Glowlog</td></tr>
        <tr><td style="font-size:16px;line-height:1.5">
          <p style="margin:0 0 12px">${escapeHtml(greeting)}</p>
          <p style="margin:0 0 12px">You haven't taken today's photo yet.</p>
          <p style="margin:0 0 24px;color:#5b6e77">${escapeHtml(line)}</p>
          <a href="${escapeHtml(input.captureUrl)}" style="display:inline-block;background:#357590;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:12px">Take today's photo</a>
        </td></tr>
        <tr><td style="font-size:12px;color:#5b6e77;padding-top:28px;line-height:1.5">
          You're getting this because you turned on daily reminders in Glowlog.
          <a href="${escapeHtml(input.unsubscribeUrl)}" style="color:#357590">Turn off reminders</a>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;

  return { subject, text, html };
}

// --- one-click unsubscribe tokens -------------------------------------------

const sign = (secret: string, userId: string) =>
  createHmac("sha256", secret).update(`unsubscribe:${userId}`).digest("base64url");

export function unsubscribeToken(secret: string, userId: string): string {
  return sign(secret, userId);
}

export function verifyUnsubscribeToken(secret: string, userId: string, token: string): boolean {
  const expected = Buffer.from(sign(secret, userId));
  const given = Buffer.from(token);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Constant-time check of an "Authorization: Bearer <secret>" header. */
export function bearerMatches(header: string | null, secret: string): boolean {
  if (!secret || !header?.startsWith("Bearer ")) return false;
  const given = Buffer.from(header.slice(7));
  const expected = Buffer.from(secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
