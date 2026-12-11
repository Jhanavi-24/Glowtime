import Link from "next/link";
import { CenteredPage } from "@/components/ui";

// The proxy normally redirects "/" to /today or /auth; this is only a fallback.
export default function Home() {
  return (
    <CenteredPage>
      <p className="text-center">
        <Link href="/auth" className="text-accent underline underline-offset-4">
          Sign in to Glowlog
        </Link>
      </p>
    </CenteredPage>
  );
}
