import { redirect } from "next/navigation";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session-user";

export const dynamic = "force-dynamic";

// Dashboard layout: oturum yoksa login ekranına döner, oturum varsa app kayıtlarını hazırlar.
export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = await createClient();
  const { user } = await getSessionUser(supabase);

  if (!user) {
    redirect("/login");
  }

  await supabase.rpc("bootstrap_user");

  return <DashboardShell>{children}</DashboardShell>;
}
