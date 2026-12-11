import { describe, expect, it } from "vitest";
import {
  UUID_RE,
  actionLabel,
  adminErrorMessage,
  confirmationMatches,
  filterUsers,
  percent,
  type AdminUser,
} from "@/lib/admin";

const user = (email: string, display_name: string): AdminUser => ({
  id: crypto.randomUUID(),
  email,
  display_name,
  status: "active",
  created_at: "2026-12-01T00:00:00Z",
  last_sign_in_at: null,
  last_photo_at: null,
  photo_count: 0,
  journey_days: 0,
  unlock_day: 15,
  onboarded: true,
  is_admin: false,
});

describe("admin helpers", () => {
  it("delete confirmation needs the exact email, ignoring case and spaces", () => {
    expect(confirmationMatches("  Asha@Example.com ", "asha@example.com")).toBe(true);
    expect(confirmationMatches("asha@example.co", "asha@example.com")).toBe(false);
    expect(confirmationMatches("", "")).toBe(false);
  });

  it("percent is safe for zero", () => {
    expect(percent(1, 3)).toBe("33%");
    expect(percent(0, 0)).toBe("–");
  });

  it("search matches name or email", () => {
    const users = [user("asha@example.com", "Asha"), user("ben@example.com", "Ben Lee")];
    expect(filterUsers(users, "LEE").map((u) => u.display_name)).toEqual(["Ben Lee"]);
    expect(filterUsers(users, "asha@").length).toBe(1);
    expect(filterUsers(users, "  ").length).toBe(2);
  });

  it("only accepts real ids", () => {
    expect(UUID_RE.test(crypto.randomUUID())).toBe(true);
    expect(UUID_RE.test("1 or 1=1")).toBe(false);
  });

  it("turns database errors and actions into plain words", () => {
    expect(adminErrorMessage({ message: "mfa_required" })).toMatch(/two-step/);
    expect(adminErrorMessage({ message: "forbidden" })).toMatch(/admin access/);
    expect(actionLabel("user.disable")).toBe("Disabled account");
    expect(actionLabel("flag.update")).toBe("flag.update");
  });
});
