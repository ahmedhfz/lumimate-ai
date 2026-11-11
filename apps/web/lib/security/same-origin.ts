import { NextResponse } from "next/server";

/**
 * Durum değiştiren route'lar için CSRF koruması: istek tarayıcının `Origin` başlığıyla uygulamanın kendi kökeninden
 * gelmeli. Origin yoksa (ya da "null" ise) reddedilir; modern tarayıcılar POST/DELETE fetch'lerinde Origin'i her zaman
 * gönderir. Beklenen köken isteğin kendi URL'sinin kökenidir (Host'u kurbanın tarayıcısı belirler, karşı site
 * değiştiremez); `allowedOrigins` ile env'den gelen kanonik köken de eklenebilir.
 *
 * Yalnız çerezli oturumla yetkilendirilen POST/PATCH/DELETE route'larında kullanın; GET durum değiştirmemelidir.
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
  return allowedOrigins.some((allowed) => allowed === origin);
}

/** Köken doğrulanamazsa 403 yanıtı, doğrulanırsa null. */
export function rejectCrossOriginRequest(request: Request, allowedOrigins: readonly string[] = []): NextResponse | null {
  if (isSameOriginRequest(request, allowedOrigins)) return null;
  return NextResponse.json(
    { error: "İstek kaynağı doğrulanamadı." },
    { status: 403, headers: { "Cache-Control": "no-store" } },
  );
}
