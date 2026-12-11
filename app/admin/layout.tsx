import { AdminShell } from "./admin-shell";

export const metadata = { title: "Admin · Glowlog" };

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return <AdminShell>{children}</AdminShell>;
}
