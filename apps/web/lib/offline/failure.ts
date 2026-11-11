// Yazma hatasının türü: kuyruk ne yapacağına buna göre karar verir (lib/offline/outbox.ts).
// - network: istek sunucuya ulaşmadı (fetch düştü; supabase-js status 0 döner). Kayıt bekler, bağlantı gelince gider.
// - auth: oturum geçersiz (401, JWT hatası). Kayıt ASLA atılmaz; kuyruk donar, oturum tazelenir ya da yeniden giriş istenir.
// - transient: sunucu geçici olarak cevap veremedi (408/425/429/5xx, şema önbelleğinde henüz olmayan fonksiyon). Beklemeli tekrar.
// - permanent: istek reddedildi (doğrulama, RLS, "bulunamadı", kimlik çakışması). Kayıt kuyruktan çıkar, kullanıcıya gösterilir.

export type FailureKind = "network" | "auth" | "transient" | "permanent";

/** Kuyruğa giren bir yazmanın sonucu: hata türüyle birlikte (kullanıcı metni `error`). */
export type SendResult<T> = { ok: true; data: T } | { ok: false; error: string; kind: FailureKind };

type RpcErrorLike = { code?: string | null; message?: string | null } | null | undefined;

/** PostgREST'in JWT hata kodları (süresi dolmuş, geçersiz ya da eksik token). */
const AUTH_CODES = new Set(["PGRST300", "PGRST301", "PGRST302", "PGRST303"]);
/** Fonksiyon şema önbelleğinde yok: migration yeni uygulandıysa birazdan gelir (kayıt atılmaz). */
const NOT_YET_CODES = new Set(["PGRST202"]);

/** supabase-js `rpc()` sonucundaki hata ve HTTP durumundan hata türü. */
export function classifyRpcFailure(error: RpcErrorLike, status: number | null | undefined): FailureKind {
  const code = error?.code ?? "";
  if (!status) return "network";
  if (status === 401 || AUTH_CODES.has(code)) return "auth";
  if (NOT_YET_CODES.has(code)) return "transient";
  if (status === 408 || status === 425 || status === 429 || status >= 500) return "transient";
  return "permanent";
}
