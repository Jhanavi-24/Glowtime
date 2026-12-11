import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_URL } from "./env";

// Service-role client: bypasses every privacy rule, so it lives only on the
// server ("server-only" makes importing it from browser code a build error).
// Used only for account actions an admin has been verified to take
// (app/admin/actions.ts). Never read photos or notes with it.
//
// SUPABASE_SECRET_KEY must NEVER be a NEXT_PUBLIC_ variable.

let client: SupabaseClient | null = null;

export function serviceKeyConfigured(): boolean {
  return Boolean(process.env.SUPABASE_SECRET_KEY);
}

export function getServiceClient(): SupabaseClient {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) {
    throw new Error("Account actions need SUPABASE_SECRET_KEY on the server. See the README.");
  }
  client ??= createClient(SUPABASE_URL, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return client;
}
