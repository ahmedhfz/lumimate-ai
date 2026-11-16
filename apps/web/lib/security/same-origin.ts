import { NextResponse } from "next/server";

/**
 * Durum değiştiren route'lar için CSRF koruması: istek tarayıcının `Origin` başlığıyla uygulamanın kendi kökeninden
 * gelmeli. Origin yoksa (ya da "null" ise) reddedilir; modern tarayıcılar POST/DELETE fetch'lerinde Origin'i her zaman
 * gönderir. Beklenen köken isteğin kendi URL'sinin kökenidir (Host'u kurbanın tarayıcısı belirler, karşı site
 * değiştiremez); `allowedOrigins` ile env'den gelen kanonik köken de eklenebilir.
 *
 * Yalnız çerezli oturumla yetkilendirilen POST/PATCH/DELETE route'larında kullanın; GET durum değiştirmemelidir.
 * Hangi route'un denetlendiği ve hangisinin neden muaf olduğu `tests/unit/same-origin-routes.test.mjs` envanterindedir;
 * yeni route o tabloya eklenmeden test kırılır.
 */
export function isSameOriginRequest(request: Request, allowedOrigins: readonly string[] = []): boolean {
  const origin = request.headers.get("origin");
  if (!origin || origin === "null") return false;

  let requestOrigin: string | null = null;
  try {
    requestOrigin = new URL(request.url).origin;
  } catch {
    requestOrigin = null;
  }

  if (requestOrigin && origin === requestOrigin) return true;
  if (allowedOrigins.some((allowed) => allowed === origin)) return true;

  // Kendi sunucumuzda (`next dev` / `next start`) `request.url` Host başlığından bağımsız olarak hep
  // `http://localhost:<port>` olur; siteye 127.0.0.1 ya da yerel ağ IP'siyle girilince köken URL ile eşleşmez.
  // Bu yüzden Origin'in host'u, tarayıcının gönderdiği Host (vekil arkasında X-Forwarded-Host) ile de karşılaştırılır.
  // Karşı site kurbanın isteğinde bu başlıkları değiştiremez (özel başlık CORS ön denetimine takılır, form gönderimi
  // başlık ekleyemez); `lib/push/request-guard.ts` aynı kuralı kullanır.
  let originHost: string;
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    return false;
  }
  const requestHost = firstHeaderValue(request.headers.get("x-forwarded-host")) ?? firstHeaderValue(request.headers.get("host"));
  return requestHost !== null && originHost === requestHost.toLowerCase();
}

function firstHeaderValue(value: string | null): string | null {
  return value?.split(",")[0]?.trim() || null;
}

/** Köken doğrulanamazsa 403 yanıtı, doğrulanırsa null. */
export function rejectCrossOriginRequest(request: Request, allowedOrigins: readonly string[] = []): NextResponse | null {
  if (isSameOriginRequest(request, allowedOrigins)) return null;
  return NextResponse.json(
    { error: "İstek kaynağı doğrulanamadı." },
    { status: 403, headers: { "Cache-Control": "no-store" } },
  );
}
