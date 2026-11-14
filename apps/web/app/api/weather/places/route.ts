import { NextResponse } from "next/server";
import { isWeatherServiceError, toWeatherPlace } from "@/lib/integrations/weather/open-meteo";
import { countryName, formatPlaceLabel, normalizePlaceQuery } from "@/lib/integrations/weather/places";
import { findPlaces } from "@/lib/integrations/weather/search";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session-user";

// Hava durumu şehri arama (Ayarlar › AI › Bağlantılar › Hava durumu). Tarayıcı Open-Meteo'ya doğrudan gitmez: arama
// sunucudan geçer (CSP connect-src 'self' kalır, kullanıcının IP'si sağlayıcıya gitmez, yer adları burada temizlenir).
// Oturum ister; kayıt yapmaz. Sonuçlar Next veri önbelleğindedir (aynı arama 1 gün).
//
// GET ?q=İzm → { places: [{ id, name, region, countryCode, country, label }] } (en çok 8; koordinat dönmez).
// 400 kısa/uzun sorgu, 401 oturum yok, 503 servis yoğun (429), 502 servis yanıt vermedi.

const MAX_RESULTS = 8;
const NO_STORE = { "Cache-Control": "no-store" };

function errorResponse(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: NO_STORE });
}

export async function GET(request: Request) {
  const query = normalizePlaceQuery(new URL(request.url).searchParams.get("q") ?? "");
  if (!query) {
    return errorResponse("Aramak için en az 2 harf yaz.", 400);
  }

  const supabase = await createClient();
  const { user } = await getSessionUser(supabase);
  if (!user) {
    return errorResponse("Oturum bulunamadı.", 401);
  }

  try {
    const ranked = await findPlaces(query);
    const places = ranked.slice(0, MAX_RESULTS).map((candidate) => {
      const place = toWeatherPlace(candidate);
      return {
        id: place.id,
        name: place.name,
        region: place.region,
        countryCode: place.countryCode,
        country: countryName(place.countryCode),
        label: formatPlaceLabel(place),
      };
    });
    return NextResponse.json({ places }, { headers: NO_STORE });
  } catch (error) {
    if (!isWeatherServiceError(error)) throw error;
    console.error("[api/weather/places] provider_failed", error.code, error.status ?? "");
    return error.code === "rate_limited"
      ? errorResponse("Hava durumu servisi şu an yoğun. Biraz sonra tekrar dene.", 503)
      : errorResponse("Şehirler aranamadı. Biraz sonra tekrar dene.", 502);
  }
}
