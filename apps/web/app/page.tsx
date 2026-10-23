import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

// Ana rota auth-first: oturum varsa Bugün, yoksa giriş ekranı (ayrı bir karşılama sayfası yok).
export default async function HomePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  redirect(user ? "/dashboard/today" : "/login");
}
