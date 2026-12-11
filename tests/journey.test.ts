import { describe, expect, it } from "vitest";
import { addDays, dayNumber, journeyStatus, todayIn } from "@/lib/journey";

function days(start: string, count: number) {
  return Array.from({ length: count }, (_, i) => addDays(start, i));
}

describe("todayIn", () => {
  it("uses the user's timezone", () => {
    const instant = new Date("2026-12-10T02:00:00Z");
    expect(todayIn("UTC", instant)).toBe("2026-12-10");
    expect(todayIn("America/Los_Angeles", instant)).toBe("2026-12-09");
    expect(todayIn("Asia/Kolkata", instant)).toBe("2026-12-10");
  });
});

describe("dayNumber", () => {
  it("counts the first photo date as day 1, across month ends", () => {
    expect(dayNumber("2026-12-10", "2026-12-10")).toBe(1);
    expect(dayNumber("2026-11-28", "2026-12-02")).toBe(5);
  });
});

describe("journeyStatus", () => {
  it("starts at day 1 with nothing unlocked", () => {
    const s = journeyStatus([], 15, "2026-12-10");
    expect(s).toMatchObject({
      journeyStart: null,
      today: 1,
      streak: 0,
      compareUnlocked: false,
      beforeAfterUnlocked: false,
      daysUntilUnlock: 14,
    });
  });

  it("matches the prototype: day 1 photo → 14 days until before & after", () => {
    const s = journeyStatus(["2026-12-10"], 15, "2026-12-10");
    expect(s).toMatchObject({ today: 1, streak: 1, daysUntilUnlock: 14 });
  });

  it("opens compare as soon as two photos exist", () => {
    const s = journeyStatus(["2026-12-05", "2026-12-08"], 15, "2026-12-10");
    expect(s.compareUnlocked).toBe(true);
    expect(s.today).toBe(6);
    expect(s.daysUntilUnlock).toBe(9);
  });

  it.each([7, 15, 30] as const)("unlocks before & after with a photo on day %i", (unlock) => {
    const dates = days("2026-11-01", unlock);
    const today = dates[dates.length - 1];
    expect(journeyStatus(dates.slice(0, -1), unlock, today).beforeAfterUnlocked).toBe(false);
    expect(journeyStatus(dates, unlock, today).beforeAfterUnlocked).toBe(true);
  });

  it("needs an actual photo on or after the unlock day, not just time passing", () => {
    const s = journeyStatus(["2026-11-01"], 7, "2026-12-10");
    expect(s.beforeAfterUnlocked).toBe(false);
    expect(s.daysUntilUnlock).toBe(0);
  });

  it("keeps the streak alive until today's photo is taken, and breaks on a gap", () => {
    expect(journeyStatus(days("2026-12-05", 5), 15, "2026-12-10").streak).toBe(5); // through yesterday
    expect(journeyStatus(days("2026-12-05", 6), 15, "2026-12-10").streak).toBe(6); // including today
    expect(journeyStatus(["2026-12-01", "2026-12-02", "2026-12-09", "2026-12-10"], 15, "2026-12-10").streak).toBe(2);
    expect(journeyStatus(days("2026-12-01", 3), 15, "2026-12-10").streak).toBe(0);
  });

  it("ignores duplicate dates", () => {
    expect(journeyStatus(["2026-12-10", "2026-12-10"], 15, "2026-12-10").photoCount).toBe(1);
  });
});
