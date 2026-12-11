import { Card } from "@/components/ui";

// Journal pages render only after the account and photo key load in the browser,
// so there is nothing to show instantly on navigation.
export const instant = false;

export default function RoutinePage() {
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-4xl font-bold sm:text-5xl">My routine</h1>
        <p className="mt-2 text-muted">
          List the products you use, in the order you apply them. You&apos;ll tick them off each day next to your photo.
        </p>
      </div>
      <Card>
        <p className="text-muted">Morning and evening routine editing arrives in Phase 2.</p>
      </Card>
    </div>
  );
}
