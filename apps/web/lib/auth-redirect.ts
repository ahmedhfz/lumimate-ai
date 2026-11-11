// Girişten sonra dönülecek uygulama içi adres (`?next=`): dashboard layout oturumsuz isteği girişe bu hedefle gönderir,
// giriş ekranı ve OAuth dönüşü (`/auth/callback`) girişten sonra oraya yönlendirir.
//
// Açık yönlendirmeye (open redirect) karşı yalnız aynı origin'deki yollar kabul edilir: "/" ile başlar, "//", ters bölü,
// boşluk ya da kontrol karakteri içermez ve URL ayrıştırması onu değiştirmez (ör. "/a/../b" ya da kodlanmamış karakter
// reddedilir). Değer kabul edilmezse varsayılan hedefe düşülür.

export const DEFAULT_AUTH_REDIRECT = "/dashboard/today";

/** Proxy'nin her sayfa isteğine eklediği istek başlığı: istenen yol ve sorgu (istemcinin gönderdiği aynı adlı başlık ezilir). */
export const REQUEST_PATH_HEADER = "x-lumimate-path";

/** Paylaşılan uzun bir bağlantı da sığar; daha uzunu varsayılana düşer. */
const MAX_NEXT_LENGTH = 4096;
const BASE_ORIGIN = "https://lumimate.invalid";

function hasSpaceOrControl(value: string) {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x20 || code === 0x7f) return true;
  }
  return /\s/u.test(value);
}

/** Güvenli uygulama içi yol; değilse `fallback`. */
export function getSafeNextPath(value: string | null | undefined, fallback: string = DEFAULT_AUTH_REDIRECT): string {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_NEXT_LENGTH) return fallback;
  if (!value.startsWith("/") || value.includes("//") || value.includes("\\") || hasSpaceOrControl(value)) return fallback;

  try {
    const parsed = new URL(value, BASE_ORIGIN);
    const unchanged = parsed.origin === BASE_ORIGIN && `${parsed.pathname}${parsed.search}${parsed.hash}` === value;
    return unchanged ? value : fallback;
  } catch {
    return fallback;
  }
}

/** Giriş ekranının adresi; hedef varsayılan değilse `?next=` ile taşınır. */
export function loginHref(next: string | null | undefined): string {
  const safe = getSafeNextPath(next);
  return safe === DEFAULT_AUTH_REDIRECT ? "/login" : `/login?next=${encodeURIComponent(safe)}`;
}

/**
 * İsteğin yolu ve sorgusu (proxy → layout). Sorgu yeniden kodlanır (sorgudaki "/" ve ":" kodlu yazılır, "//" kalmaz);
 * Next'in RSC isteklerine eklediği `_rsc` çıkarılır. Hedef olamayacak kadar uzunsa yalnız yol taşınır (başlık şişmesin).
 */
export function requestPathOf(url: { pathname: string; search: string }): string {
  const params = new URLSearchParams(url.search);
  params.delete("_rsc");
  const query = params.toString();
  const path = query ? `${url.pathname}?${query}` : url.pathname;
  if (path.length <= MAX_NEXT_LENGTH) return path;
  return url.pathname.length <= MAX_NEXT_LENGTH ? url.pathname : DEFAULT_AUTH_REDIRECT;
}
