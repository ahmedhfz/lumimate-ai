import type { SupabaseClient } from "@supabase/supabase-js";
import { fallbackProfile, getAuthDisplayName, mapDashboardProfile, type RankRow } from "@/lib/features/profile/mappers";
import type { DashboardProfile } from "@/lib/features/profile/types";

type SupabaseAnyClient = SupabaseClient;

export async function fetchDashboardProfile(supabase: SupabaseAnyClient): Promise<DashboardProfile> {
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) return fallbackProfile;

  const [{ data: profile }, { data: ranks }] = await Promise.all([
    supabase.from("profiles").select("display_name,avatar_url,total_xp,current_rank_id").eq("id", user.id).maybeSingle(),
    supabase.from("ranks").select("id,name,level,min_xp").order("min_xp", { ascending: true }),
  ]);

  const authDisplayName = getAuthDisplayName(user.user_metadata);
  const email = user.email ?? "";

  if (!profile?.display_name && authDisplayName) {
    // Eski kullanıcılarda profil adı boş kalmış olabilir; auth metadata ile sessizce tamamlıyoruz.
    await supabase.from("profiles").update({ display_name: authDisplayName }).eq("id", user.id);
  }

  return mapDashboardProfile({
    profile,
    ranks: (ranks ?? []) as RankRow[],
    authDisplayName,
    email,
  });
}
