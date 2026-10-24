import type { SupabaseClient } from "@supabase/supabase-js";
import type { MutationResult } from "@lumimate/shared";
import { fallbackProfile, getAuthDisplayName, mapDashboardProfile, type RankRow } from "@/lib/features/profile/mappers";
import type { DashboardProfile } from "@/lib/features/profile/types";

type SupabaseAnyClient = SupabaseClient;

export async function fetchDashboardProfile(supabase: SupabaseAnyClient): Promise<DashboardProfile> {
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) return fallbackProfile;

  const [{ data: profile, error: profileError }, { data: ranks, error: ranksError }] = await Promise.all([
    supabase.from("profiles").select("display_name,avatar_url,total_xp,current_rank_id").eq("id", user.id).maybeSingle(),
    supabase.from("ranks").select("id,name,level,min_xp").order("min_xp", { ascending: true }),
  ]);

  const authDisplayName = getAuthDisplayName(user.user_metadata);
  const email = user.email ?? "";

  // Profil okunamadıysa adın boş olduğu bilinmez: kayıtlı adın üzerine yazılmaz.
  if (!profileError && !profile?.display_name && authDisplayName) {
    // Eski kullanıcılarda profil adı boş kalmış olabilir; auth metadata ile sessizce tamamlıyoruz.
    await supabase.from("profiles").update({ display_name: authDisplayName }).eq("id", user.id);
  }

  const mapped = mapDashboardProfile({
    profile,
    ranks: (ranks ?? []) as RankRow[],
    authDisplayName,
    email,
  });
  // Okuma hatasında XP 0 / "Rank 1" / "En yüksek rank" gibi varsayılanlar gerçek değer sanılmasın. Rank tablosu hiç
  // boş olmaz (20 seviye); boş liste de okunamamış sayılır, yoksa her XP "en yüksek rank" görünür.
  return profileError || ranksError || !ranks?.length ? { ...mapped, incomplete: true } : mapped;
}

/**
 * Ayarlar → profil: görünen adı kaydeder. Mevcut yazma yoluyla aynı (profiles.display_name; authenticated'a yalnız bu
 * kolonlarda update izni var). Çağıran başarıdan sonra PROFILE_CHANGED_EVENT yayınlar ki kabuk ve sayfalar yenilensin.
 */
export async function updateProfileDisplayName(
  supabase: SupabaseAnyClient,
  displayName: string,
): Promise<MutationResult<void>> {
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) return { ok: false, error: "Oturum bulunamadı. Yeniden giriş yapıp tekrar dene." };

  const { error } = await supabase.from("profiles").update({ display_name: displayName }).eq("id", user.id);
  if (error) return { ok: false, error: "Ad kaydedilemedi. Bağlantını kontrol edip tekrar dene." };

  return { ok: true, data: undefined };
}
