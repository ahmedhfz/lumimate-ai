// Beslenme RPC hata kodlarını kullanıcıya gösterilebilir Türkçe mesajlara çevirir.
// Ham veritabanı mesajı (sqlerrm) kullanıcıya gösterilmez.

export type NutritionRpcError = { code?: string | null; message?: string | null } | null | undefined;

const NUTRITION_ERROR_MESSAGES: Record<string, string> = {
  "22023": "Girilen değerlerden biri geçersiz. Kontrol edip tekrar dene.",
  P0002: "Kayıt bulunamadı. Sayfayı yenileyip tekrar dene.",
  "42501": "Oturumun sona ermiş. Tekrar giriş yap.",
  "23505": "Bu barkod kütüphanende başka bir üründe kayıtlı.",
};

export function getNutritionErrorMessage(error: NutritionRpcError, fallback: string): string {
  const code = error?.code ?? "";
  return NUTRITION_ERROR_MESSAGES[code] ?? fallback;
}
