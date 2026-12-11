// Shared, pure helpers for the admin panel (used by browser views, server
// actions and tests).

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ActionResult = { ok: true; message: string } | { ok: false; error: string };

export type AdminMetrics = {
  total_users: number;
  onboarded_users: number;
  new_users_7d: number;
  active_users_7d: number;
  users_with_photos: number;
  reached_unlock: number;
  disabled_users: number;
  photos_total: number;
  photos_today: number;
};

export type AdminUser = {
  id: string;
  email: string;
  display_name: string;
  status: "active" | "disabled";
  created_at: string;
  last_sign_in_at: string | null;
  last_photo_at: string | null;
  photo_count: number;
  journey_days: number;
  unlock_day: number;
  onboarded: boolean;
  is_admin: boolean;
};

export type AuditEntry = {
  id: number;
  created_at: string;
  actor_email: string | null;
  action: string;
  target_id: string | null;
  target_email: string | null;
  details: Record<string, unknown>;
};

/** Typed confirmation for deleting an account: the email, ignoring case and spaces. */
export function confirmationMatches(typed: string, email: string): boolean {
  const clean = (s: string) => s.trim().toLowerCase();
  return clean(email) !== "" && clean(typed) === clean(email);
}

/** "40%" style share, safe for zero. */
export function percent(part: number, whole: number): string {
  if (!whole) return "–";
  return `${Math.round((part / whole) * 100)}%`;
}

/** Case-insensitive search on name and email. */
export function filterUsers(users: AdminUser[], query: string): AdminUser[] {
  const q = query.trim().toLowerCase();
  if (!q) return users;
  return users.filter((u) => u.email.toLowerCase().includes(q) || u.display_name.toLowerCase().includes(q));
}

const ACTION_LABELS: Record<string, string> = {
  "user.disable": "Disabled account",
  "user.enable": "Re-enabled account",
  "user.delete": "Deleted account and all its data",
};

export function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action;
}

/** Supabase errors from the staff functions → plain words. */
export function adminErrorMessage(err: unknown): string {
  const message = err && typeof err === "object" && "message" in err ? String(err.message) : "";
  if (message === "mfa_required") return "Verify your two-step login code to use the admin panel.";
  if (message === "forbidden") return "You don't have admin access.";
  return message || "Something went wrong. Please try again.";
}
