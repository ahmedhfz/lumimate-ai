import type { SupabaseClient } from "@supabase/supabase-js";

export type SessionUser = { id: string };

/**
 * Oturum sahibinin kimliği (sunucu tarafı). Access token asimetrik imzalıdır (ES256); `getClaims()` onu önbellekteki
 * JWKS ile yerelde doğrular, `getUser()` gibi her istekte Auth sunucusuna tur atmaz. Süresi dolmuş token önce
 * `getSession()` içinde yenilenir (çerezler istemcinin `setAll`'ıyla yazılır).
 *
 * Ödünleşim: çıkış yapılmış ya da iptal edilmiş oturumun token'ı süresi dolana kadar (varsayılan 1 saat) geçerli
 * sayılır; veri erişimini yine RLS sınırlar. Yalnız `id` döner: user_metadata token yenilenene kadar bayat kalabilir,
 * onu okuyan kod `getUser()`/`getSession()` kullanmalı.
 */
export async function getSessionUser(supabase: Pick<SupabaseClient, "auth">) {
  const { data, error } = await supabase.auth.getClaims();
  const sub = data?.claims?.sub;
  const user: SessionUser | null = typeof sub === "string" && sub ? { id: sub } : null;

  return { user, error };
}
