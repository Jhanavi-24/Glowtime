import { OverviewView } from "./overview-view";

// Admin pages load in the browser after the role and two-step checks.
export const instant = false;

export default function AdminOverviewPage() {
  return <OverviewView />;
}
