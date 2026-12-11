"use server";

// Admin account actions. Server Functions can be called with a direct POST, so
// every one re-checks who is calling: signed in, role 'admin', and a session
// that passed two-step login (aal2). Only then is the service role used.
// Each action is written to the audit log with no photo or note content.

import { UUID_RE, confirmationMatches, type ActionResult } from "@/lib/admin";
import { PHOTO_BUCKET } from "@/lib/supabase/env";
import { getServiceClient, serviceKeyConfigured } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { headers } from "next/headers";
import { emailConfigured, sendReminder } from "@/lib/email/send";

class Denied extends Error {}

const BAN_FOREVER = "876000h"; // 100 years

async function requireStaff(): Promise<string> {
  const sb = await createSupabaseServerClient();
  const { data } = await sb.auth.getClaims(); // verifies the token's signature
  const claims = data?.claims;
  if (!claims?.sub) throw new Denied("Please sign in again.");
  if (claims.aal !== "aal2") throw new Denied("Verify your two-step login code first.");
  const { data: isAdmin, error } = await sb.rpc("is_admin");
  if (error || isAdmin !== true) throw new Denied("You don't have admin access.");
  return claims.sub;
}

/** Checks the caller and the target; returns both plus a service client. */
async function prepare(targetId: unknown) {
  const actorId = await requireStaff();
  if (typeof targetId !== "string" || !UUID_RE.test(targetId)) throw new Denied("Unknown account.");
  if (targetId === actorId) throw new Denied("You can't change your own account from the admin panel.");
  if (!serviceKeyConfigured()) {
    throw new Denied("Account actions need SUPABASE_SECRET_KEY on the server. See the README.");
  }
  const service = getServiceClient();
  const { data: roles, error } = await service.from("user_roles").select("role").eq("user_id", targetId);
  if (error) throw error;
  if (roles.length > 0) throw new Denied("Admin accounts can't be changed here. Remove the admin role first.");
  return { actorId, targetId, service };
}

async function audit(
  service: SupabaseClient,
  actorId: string,
  action: string,
  targetId: string,
  details: Record<string, unknown> = {},
) {
  const { error } = await service.from("audit_log").insert({ actor_id: actorId, action, target_id: targetId, details });
  if (error) throw error;
}

async function run(work: () => Promise<string>): Promise<ActionResult> {
  try {
    return { ok: true, message: await work() };
  } catch (err) {
    if (err instanceof Denied) return { ok: false, error: err.message };
    console.error("[admin action]", err);
    const message = err && typeof err === "object" && "message" in err ? String(err.message) : "";
    return { ok: false, error: message || "Something went wrong. Please try again." };
  }
}

export async function setAccountDisabled(targetId: string, disabled: boolean): Promise<ActionResult> {
  return run(async () => {
    const { actorId, service } = await prepare(targetId);
    // The ban stops sign-in and session refresh, so the person is signed out
    // within the hour their current access token is valid for.
    const { error: banError } = await service.auth.admin.updateUserById(targetId, {
      ban_duration: disabled ? BAN_FOREVER : "none",
    });
    if (banError) throw banError;
    const { error } = await service
      .from("profiles")
      .update({ status: disabled ? "disabled" : "active" })
      .eq("id", targetId);
    if (error) throw error;
    await audit(service, actorId, disabled ? "user.disable" : "user.enable", targetId);
    return disabled ? "Account disabled. They can't sign in until you re-enable it." : "Account re-enabled.";
  });
}

export async function deleteAccount(targetId: string, typedEmail: string): Promise<ActionResult> {
  return run(async () => {
    const { actorId, service } = await prepare(targetId);
    const { data: target, error: userError } = await service.auth.admin.getUserById(targetId);
    if (userError) throw userError;
    if (typeof typedEmail !== "string" || !confirmationMatches(typedEmail, target.user.email ?? "")) {
      throw new Denied("The email you typed doesn't match this account.");
    }

    // 1. Every stored (encrypted) photo file in the user's folder.
    const paths: string[] = [];
    for (let offset = 0; ; offset += 1000) {
      const { data: files, error } = await service.storage.from(PHOTO_BUCKET).list(targetId, { limit: 1000, offset });
      if (error) throw error;
      paths.push(...files.map((f) => `${targetId}/${f.name}`));
      if (files.length < 1000) break;
    }
    for (let i = 0; i < paths.length; i += 1000) {
      const { error } = await service.storage.from(PHOTO_BUCKET).remove(paths.slice(i, i + 1000));
      if (error) throw error;
    }

    // 2. The account. Deleting it cascades to every row: profile, routine,
    //    days, notes, photo records and wrapped keys.
    const { error: deleteError } = await service.auth.admin.deleteUser(targetId);
    if (deleteError) throw deleteError;

    await audit(service, actorId, "user.delete", targetId, { files_removed: paths.length });
    return "Account and all its data deleted.";
  });
}

/** Sends the reminder email to the signed-in admin, to check the email setup. */
export async function sendTestReminder(): Promise<ActionResult> {
  return run(async () => {
    const actorId = await requireStaff();
    if (!emailConfigured()) {
      throw new Denied("Email isn't set up yet: add the SMTP_* settings and CRON_SECRET (see the README).");
    }
    const service = getServiceClient();
    const { data, error } = await service.auth.admin.getUserById(actorId);
    if (error) throw error;
    const email = data.user.email;
    if (!email) throw new Denied("Your account has no email address.");
    const siteUrl = (process.env.SITE_URL || (await headers()).get("origin") || "").replace(/\/+$/, "");
    if (!siteUrl) throw new Denied("Set SITE_URL to your site's address.");
    await sendReminder(siteUrl, {
      userId: actorId,
      email,
      name: String(data.user.user_metadata?.display_name ?? ""),
      localDate: new Date().toISOString().slice(0, 10),
      firstDay: null,
      unlockDay: 15,
    });
    return `Test reminder sent to ${email}. Check your inbox (and spam).`;
  });
}
