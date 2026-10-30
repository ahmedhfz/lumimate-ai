import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session-user";

export const dynamic = "force-dynamic";

// Ana rota auth-first: oturum varsa Bugün, yoksa giriş ekranı (ayrı bir karşılama sayfası yok).
export default async function HomePage() {
  const supabase = await createClient();
  const { user } = await getSessionUser(supabase);

  redirect(user ? "/dashboard/today" : "/login");
}
