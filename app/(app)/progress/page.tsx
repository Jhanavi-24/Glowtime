import { Card } from "@/components/ui";

// Journal pages render only after the account and photo key load in the browser,
// so there is nothing to show instantly on navigation.
export const instant = false;

export default function ProgressPage() {
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-4xl font-bold sm:text-5xl">Progress</h1>
        <p className="mt-2 text-muted">How you were before, and how your skin is now.</p>
      </div>
      <Card>
        <p className="text-muted">Before &amp; after, compare two days and your photo timeline arrive in Phase 3.</p>
      </Card>
    </div>
  );
}
