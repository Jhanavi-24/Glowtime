import { Suspense } from "react";
import { CenteredPage, Spinner } from "@/components/ui";
import { AuthForm } from "./auth-form";

export default function AuthPage() {
  return (
    <CenteredPage>
      <Suspense fallback={<Spinner />}>
        <AuthForm />
      </Suspense>
    </CenteredPage>
  );
}
