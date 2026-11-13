import { NextResponse } from "next/server";
import { getPlace, isWeatherServiceError } from "@/lib/integrations/weather/open-meteo";
import { countryName, formatPlaceLabel, isPlaceId, type WeatherPlace } from "@/lib/integrations/weather/places";
import { deleteWeatherLocation, readWeatherLocation, saveWeatherLocation } from "@/lib/integrations/weather/store";
import { rejectCrossOriginRequest } from "@/lib/security/same-origin";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session-user";

// Kullanıcının hava durumu şehri (Ayarlar › AI › Bağlantılar › Hava durumu; Lumi'nin get_weather aracı kullanır).
// GET    → { location: { id, name, region, countryCode, country, label } | null } (koordinat dönmez; `id` "Geri al" için).
// PUT    → aynı köken + oturum; gövde { placeId }. Sunucu yeri Open-Meteo'dan kimlikle yeniden çözer (istemcinin
//          gönderdiği ad ya da koordinat kaydedilmez), temizler, koordinatı 2 ondalığa yuvarlar ve kaydeder.
//          → { location }. 404 yer bulunamadı, 503/502 servis.
// DELETE → aynı köken + oturum; → { deleted }.

const NO_STORE = { "Cache-Control": "no-store" };

function errorResponse(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: NO_STORE });
}

function toPublicLocation(place: WeatherPlace) {
  return {
    id: place.id,
    name: place.name,
    region: place.region,
    countryCode: place.countryCode,
    country: countryName(place.countryCode),
    label: formatPlaceLabel(place),
  };
}

async function authenticate() {
  const supabase = await createClient();
  const { user } = await getSessionUser(supabase);
  return { supabase, user };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function GET() {
  const { supabase, user } = await authenticate();
  if (!user) {
    return errorResponse("Oturum bulunamadı.", 401);
  }

  try {
    const location = await readWeatherLocation(supabase, user.id);
    return NextResponse.json({ location: location ? toPublicLocation(location) : null }, { headers: NO_STORE });
  } catch {
    return errorResponse("Hava durumu şehri okunamadı.", 500);
  }
}

export async function PUT(request: Request) {
  const crossOrigin = rejectCrossOriginRequest(request);
  if (crossOrigin) return crossOrigin;

  const { supabase, user } = await authenticate();
  if (!user) {
    return errorResponse("Oturum bulunamadı.", 401);
  }

  const body = await request.json().catch(() => null);
  if (!isRecord(body) || Object.keys(body).length !== 1 || !isPlaceId(body.placeId)) {
    return errorResponse("Şehir seçimi geçersiz.", 400);
  }

  let place: WeatherPlace;
  try {
    place = await getPlace(body.placeId);
  } catch (error) {
    if (!isWeatherServiceError(error)) throw error;
    if (error.code === "not_found") return errorResponse("Şehir bulunamadı. Yeniden ara.", 404);
    console.error("[api/weather/location] provider_failed", error.code, error.status ?? "");
    return error.code === "rate_limited"
      ? errorResponse("Hava durumu servisi şu an yoğun. Biraz sonra tekrar dene.", 503)
      : errorResponse("Şehir kaydedilemedi. Biraz sonra tekrar dene.", 502);
  }

  try {
    await saveWeatherLocation(supabase, place);
  } catch {
    return errorResponse("Şehir kaydedilemedi. Biraz sonra tekrar dene.", 500);
  }
  return NextResponse.json({ location: toPublicLocation(place) }, { headers: NO_STORE });
}

export async function DELETE(request: Request) {
  const crossOrigin = rejectCrossOriginRequest(request);
  if (crossOrigin) return crossOrigin;

  const { supabase, user } = await authenticate();
  if (!user) {
    return errorResponse("Oturum bulunamadı.", 401);
  }

  try {
    const deleted = await deleteWeatherLocation(supabase);
    return NextResponse.json({ deleted }, { headers: NO_STORE });
  } catch {
    return errorResponse("Şehir kaldırılamadı. Biraz sonra tekrar dene.", 500);
  }
}
