import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import { buildReminderEmail, unsubscribeToken, type ReminderInput } from "./reminder";

// Sends email over SMTP. Works with a free Gmail account (app password), and
// later with Resend or any other provider by changing only the SMTP_* settings.
//
//   SMTP_HOST   smtp.gmail.com
//   SMTP_PORT   465
//   SMTP_USER   the sending Gmail address
//   SMTP_PASS   a Gmail *app password* (not the normal password)
//   EMAIL_FROM  optional, e.g. "Glowlog <glowlog.reminders@gmail.com>"
//   CRON_SECRET random string; protects the cron route and signs unsubscribe links

let transport: Transporter | null = null;

export function emailConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS && process.env.CRON_SECRET);
}

function getTransport(): Transporter {
  if (!emailConfigured()) throw new Error("Email isn't set up yet: add the SMTP_* settings and CRON_SECRET (see the README).");
  const port = Number(process.env.SMTP_PORT || 465);
  transport ??= nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
  return transport;
}

type Recipient = Omit<ReminderInput, "captureUrl" | "unsubscribeUrl"> & { userId: string; email: string };

export async function sendReminder(siteUrl: string, to: Recipient): Promise<void> {
  const unsubscribeUrl = `${siteUrl}/api/reminders/unsubscribe?u=${to.userId}&t=${unsubscribeToken(process.env.CRON_SECRET!, to.userId)}`;
  const { subject, text, html } = buildReminderEmail({ ...to, captureUrl: `${siteUrl}/today?capture=1`, unsubscribeUrl });
  await getTransport().sendMail({
    from: process.env.EMAIL_FROM || `Glowlog <${process.env.SMTP_USER}>`,
    to: to.email,
    subject,
    text,
    html,
    headers: {
      // Lets Gmail, Apple Mail etc. show their own one-click "Unsubscribe" button.
      "List-Unsubscribe": `<${unsubscribeUrl}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  });
}

/** The site's public address for links: SITE_URL if set, else where the request came in. */
export function siteUrlFrom(request: Request): string {
  return (process.env.SITE_URL || new URL(request.url).origin).replace(/\/+$/, "");
}
