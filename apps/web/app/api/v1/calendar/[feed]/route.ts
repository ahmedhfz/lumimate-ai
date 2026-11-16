import { buildCalendarFeed } from "@/lib/calendar-feed/events";
import { readCalendarFeedToken } from "@/lib/calendar-feed/constants";
import { createPersonalApiClient, readPersonalApiConfig, secondsUntilIstanbulMidnight } from "@/lib/personal-api/request";

// Takvim adresi: GET /api/v1/calendar/<belirteç>.ics → görevlerin iCalendar beslemesi (salt okunur). Çerezsizdir ve
// köken denetimi yapmaz: takvim sunucuları (Google, Apple, Outlook) adresi oturumsuz okur, kimlik adresteki gizli
// belirteçtir. proxy.ts /api/v1/ yollarına girmez (oturum yenilemesi ve çerez yok). Veritabanına oturumsuz anon
// istemciyle gidilir (service-role yok); belirteç, hız sınırı ve sahiplik calendar_feed_events'tedir.
//
// Gizlilik: belirteç yolda olduğu için hiçbir yere loglanmaz (hata günlüğüne yalnız hata kodu); Sentry temizleyicisi
// "lmc_…" geçen her metni filtreler; ürün olayı yazılmaz. Biçimi bozuk, tanınmayan, yenilenmiş ve kapatılmış adres aynı
// 404'ü alır. Cevap hiçbir yerde saklanmaz (no-store) ve arama motorlarına kapalıdır. Sözleşme: docs/CALENDAR_FEED.md.

// Referrer-Policy burada verilmez: next.config.ts'teki genel güvenlik başlığı her cevapta onu ezer (cevap HTML değil,
// bağlantı izlenmez).
const BASE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
};

function plain(status: number, body: string, headers: Record<string, string> = {}) {
  return new Response(body, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", ...BASE_HEADERS, ...headers },
  });
}

const notFound = () => plain(404, "Takvim adresi bulunamadı ya da kapatıldı.\n");
const failed = () => plain(502, "Takvim şu an okunamadı; biraz sonra tekrar dene.\n");

type DbError = { code?: string | null; details?: string | null } | null | undefined;

function errorResponse(error: DbError, now: Date) {
  switch (error?.code) {
    case "42501":
      return notFound();
    case "54000":
      return error.details === "day"
        ? plain(429, "Bugünlük okuma sınırı doldu.\n", { "Retry-After": String(secondsUntilIstanbulMidnight(now)) })
        : plain(429, "Çok sık okuma; bir dakika sonra tekrar dene.\n", { "Retry-After": "60" });
    default:
      console.error("[api/v1/calendar] rpc_failed", error?.code || "unknown");
      return failed();
  }
}

// Segment adı bilerek "feed": Sentry temizleyicisi "token" geçen metni sildiği için işlem adı
// ("GET /api/v1/calendar/[feed]") okunur kalır; segmentin değeri (belirteç) ise "lmc_" kuralıyla silinir.
export async function GET(request: Request, context: { params: Promise<{ feed: string }> }) {
  const config = readPersonalApiConfig();
  if (!config) return plain(503, "Takvim adresi şu an kullanılamıyor.\n");

  const { feed: segment } = await context.params;
  const token = readCalendarFeedToken(segment);
  if (!token) return notFound();

  const now = new Date();
  try {
    const client = createPersonalApiClient(config);
    const { data, error } = await client.rpc("calendar_feed_events", { p_token: token });
    if (error) return errorResponse(error, now);

    const body = buildCalendarFeed(data, { origin: new URL(request.url).origin, now });
    return new Response(body, {
      status: 200,
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": 'inline; filename="lumimate-gorevler.ics"',
        ...BASE_HEADERS,
      },
    });
  } catch (error) {
    // Hata nesnesi istek ayrıntısı (adres) taşıyabilir: yalnız adı loglanır.
    console.error("[api/v1/calendar] unexpected", error instanceof Error ? error.name : "unknown");
    return failed();
  }
}
