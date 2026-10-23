import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

// Eski misafir onboarding'i kaldırıldı (SPEC §8): tanışma artık kayıttan sonra dashboard'da tam ekran açılır.
// Oturumlu ziyaret Bugün'e (tanışma orada açılır), oturumsuz ziyaret kayda gider.
export default async function OnboardingPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  redirect(user ? "/dashboard/today" : "/signup");
}
