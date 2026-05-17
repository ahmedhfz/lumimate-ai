import { DashboardShell } from "@/components/layout/DashboardShell";

// Dashboard layout: tüm dashboard sayfalarını ortak shell içine alır.
export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <DashboardShell>{children}</DashboardShell>;
}
