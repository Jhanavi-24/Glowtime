import { serviceKeyConfigured } from "@/lib/supabase/admin";
import { UsersView } from "./users-view";

// Admin pages load in the browser after the role and two-step checks.
export const instant = false;

export default function AdminUsersPage() {
  return <UsersView actionsEnabled={serviceKeyConfigured()} />;
}
