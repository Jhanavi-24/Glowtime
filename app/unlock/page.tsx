import { Suspense } from "react";
import { CenteredPage, Spinner } from "@/components/ui";
import { UnlockForm } from "./unlock-form";

export default function UnlockPage() {
  return (
    <CenteredPage>
      <Suspense fallback={<Spinner />}>
        <UnlockForm />
      </Suspense>
    </CenteredPage>
  );
}
