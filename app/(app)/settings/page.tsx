import { SettingsView } from "./settings-view";

// Journal pages render only after the account and photo key load in the browser,
// so there is nothing to show instantly on navigation.
export const instant = false;

export default function SettingsPage() {
  return <SettingsView />;
}
