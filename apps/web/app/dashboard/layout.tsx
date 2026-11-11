import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { REQUEST_PATH_HEADER, loginHref } from "@/lib/auth-redirect";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session-user";

export const dynamic = "force-dynamic";

// Dashboard layout: oturum yoksa login ekranına döner (istenen adres `?next=` ile taşınır, girişten sonra oraya
// dönülür; yolu proxy iletir), oturum varsa app kayıtlarını hazırlar.
export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = await createClient();
  const { user } = await getSessionUser(supabase);

  if (!user) {
    redirect(loginHref((await headers()).get(REQUEST_PATH_HEADER)));
  }

  await supabase.rpc("bootstrap_user");

  // Kullanıcı kimliği çevrimdışı veri katmanının anahtarıdır (önbellek ve kuyruk kullanıcıya bağlı; ağ gerekmeden bilinir).
  return <DashboardShell userId={user.id}>{children}</DashboardShell>;
}
