// Day counting, streaks and unlock rules. Dates are 'YYYY-MM-DD' strings in the
// user's own timezone, so "today" means today where the user is.

import { getDayOffset } from "./test-clock";

export type UnlockDay = 7 | 15 | 30;
export const UNLOCK_DAYS: UnlockDay[] = [7, 15, 30];

/**
 * Today's date in a timezone, as YYYY-MM-DD. Without an explicit `now`, the
 * development test clock (if set) moves this forward.
 */
export function todayIn(timeZone: string, now?: Date): string {
  // en-CA formats as YYYY-MM-DD
  const date = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now ?? new Date());
  return now ? date : addDays(date, getDayOffset());
}

function toUtcDays(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
}

export function daysBetween(from: string, to: string): number {
  return toUtcDays(to) - toUtcDays(from);
}

export function addDays(date: string, days: number): string {
  return new Date((toUtcDays(date) + days) * 86_400_000).toISOString().slice(0, 10);
}

/** Day 1 is the journey's first photo date. */
export function dayNumber(journeyStart: string, date: string): number {
  return daysBetween(journeyStart, date) + 1;
}

export type JourneyStatus = {
  journeyStart: string | null;
  /** Day number of `today` (1 if there is no photo yet). */
  today: number;
  streak: number;
  photoCount: number;
  compareUnlocked: boolean;
  beforeAfterUnlocked: boolean;
  daysUntilUnlock: number;
};

export function journeyStatus(
  photoDates: string[],
  unlockDay: UnlockDay,
  today: string,
): JourneyStatus {
  const dates = [...new Set(photoDates)].sort();
  const journeyStart = dates[0] ?? null;
  const todayNumber = journeyStart ? dayNumber(journeyStart, today) : 1;

  // Streak: consecutive days with a photo, ending today (or yesterday, so the
  // streak isn't shown as broken before today's photo is taken).
  const have = new Set(dates);
  let cursor = have.has(today) ? today : addDays(today, -1);
  let streak = 0;
  while (have.has(cursor)) {
    streak++;
    cursor = addDays(cursor, -1);
  }

  const beforeAfterUnlocked =
    journeyStart !== null && dates.some((d) => dayNumber(journeyStart, d) >= unlockDay);

  return {
    journeyStart,
    today: todayNumber,
    streak,
    photoCount: dates.length,
    compareUnlocked: dates.length >= 2,
    beforeAfterUnlocked,
    daysUntilUnlock: beforeAfterUnlocked ? 0 : Math.max(0, unlockDay - todayNumber),
  };
}
