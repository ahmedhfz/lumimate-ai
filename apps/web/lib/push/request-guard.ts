// Oturum çerezli push route'ları (bildirim eylemi, deneme bildirimi) için CSRF koruması: istek aynı origin'den
// gelmeli. Tarayıcı POST'ta Origin başlığını her zaman gönderir ve sayfalar onu değiştiremez; service worker'ın
// fetch'i de kendi origin'ini taşır. Sec-Fetch-Site varsa same-origin olmalı. Gövde JSON olmalı (basit form isteği
// değil).

function firstHeaderValue(value: string | null) {
  return value?.split(",")[0]?.trim() || null;
}

export function isSameOriginRequest(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || origin === "null") return false;

  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin") return false;

  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    return false;
  }

  let requestHost =
    firstHeaderValue(request.headers.get("x-forwarded-host")) ?? firstHeaderValue(request.headers.get("host"));
  if (!requestHost) {
    try {
      requestHost = new URL(request.url).host;
    } catch {
      return false;
    }
  }

  return originHost.toLowerCase() === requestHost.toLowerCase();
}

export function isJsonRequest(request: Request) {
  return (request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json");
}
