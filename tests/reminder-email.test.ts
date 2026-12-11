import { describe, expect, it } from "vitest";
import {
  bearerMatches,
  buildReminderEmail,
  progressLine,
  unsubscribeToken,
  verifyUnsubscribeToken,
} from "@/lib/email/reminder";

const base = {
  name: "Asha Rao",
  localDate: "2026-12-15",
  firstDay: "2026-12-10",
  unlockDay: 15,
  captureUrl: "https://glowlog.example/today?capture=1",
  unsubscribeUrl: "https://glowlog.example/api/reminders/unsubscribe?u=x&t=y",
};

describe("reminder email", () => {
  it("shows the journey day and the countdown", () => {
    expect(progressLine("2026-12-15", "2026-12-10", 15)).toBe("Day 6 of 15 · 9 days until your before & after.");
    expect(progressLine("2026-12-23", "2026-12-10", 15)).toMatch(/opens tomorrow/);
    expect(progressLine("2026-12-24", "2026-12-10", 15)).toMatch(/opens your before & after/);
    expect(progressLine("2026-12-30", "2026-12-10", 15)).toBe("Day 21. Keep your streak going.");
    expect(progressLine("2026-12-15", null, 7)).toMatch(/day 1/);
  });

  it("has the camera link, an unsubscribe link and a first-name greeting", () => {
    const { subject, text, html } = buildReminderEmail(base);
    expect(subject).toMatch(/today's Glowlog photo/);
    expect(text).toContain("Hi Asha,");
    expect(text).toContain(base.captureUrl);
    expect(text).toContain(base.unsubscribeUrl);
    expect(html).toContain('href="https://glowlog.example/today?capture=1"');
    expect(html).toContain("Turn off reminders");
  });

  it("escapes names so they can't inject HTML", () => {
    const { html } = buildReminderEmail({ ...base, name: '<img src=x onerror="alert(1)">' });
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img");
  });
});

describe("signed links and cron auth", () => {
  const secret = "test-secret-value";
  const user = "6f1c2a8e-0000-4000-8000-000000000001";

  it("unsubscribe tokens only verify for the same user and secret", () => {
    const token = unsubscribeToken(secret, user);
    expect(verifyUnsubscribeToken(secret, user, token)).toBe(true);
    expect(verifyUnsubscribeToken(secret, "6f1c2a8e-0000-4000-8000-000000000002", token)).toBe(false);
    expect(verifyUnsubscribeToken("other-secret", user, token)).toBe(false);
    expect(verifyUnsubscribeToken(secret, user, token.slice(0, -1))).toBe(false);
  });

  it("cron route needs the exact bearer secret", () => {
    expect(bearerMatches(`Bearer ${secret}`, secret)).toBe(true);
    expect(bearerMatches(`Bearer ${secret}x`, secret)).toBe(false);
    expect(bearerMatches(null, secret)).toBe(false);
    expect(bearerMatches("Bearer ", "")).toBe(false);
  });
});
