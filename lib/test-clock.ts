// Development-only "test clock": shifts the app's idea of today forward by a
// number of days, so a multi-day journey can be tried in one sitting.
// Stored in this browser only. Production builds always return 0, because
// NODE_ENV is fixed at build time and the code below is removed.

const STORAGE_KEY = "glowtime-test-day-offset";

export const testClockAvailable = process.env.NODE_ENV === "development";

export function getDayOffset(): number {
  if (!testClockAvailable || typeof window === "undefined") return 0;
  const value = Number(window.localStorage.getItem(STORAGE_KEY));
  return Number.isInteger(value) && value > 0 ? value : 0;
}

export function setDayOffset(days: number) {
  if (!testClockAvailable) return;
  if (days > 0) window.localStorage.setItem(STORAGE_KEY, String(days));
  else window.localStorage.removeItem(STORAGE_KEY);
}
