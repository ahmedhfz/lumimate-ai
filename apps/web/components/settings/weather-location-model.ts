// Ayarlar → AI → Bağlantılar: hava durumu şehrinin saf modeli (DOM'dan ve ağdan bağımsız, birim testli).
// Sunucu sözleşmesi:
// - GET /api/weather/location → { location: { id, name, region, countryCode, country, label } | null }
// - PUT /api/weather/location { placeId } → { location }
// - DELETE /api/weather/location → { deleted }
// - GET /api/weather/places?q= → { places: [{ id, name, region, countryCode, country, label }] }
// Sunucunun etiketi kullanılmaz: ad, il ve ülke kodu yeniden temizlenir ve etiket burada aynı kuralla kurulur.
// Metinler kullanıcıya görünür: kısa, sakin, teknik terimsiz.

import { cleanPlaceText, formatPlaceLabel, isCountryCode, isPlaceId } from "@/lib/integrations/weather/places";

export type WeatherPlaceView = {
  /** Open-Meteo yer kimliği: kaydetme ve "Geri al" bununla yapılır (sunucu yeri yeniden çözer). */
  id: number;
  name: string;
  region: string | null;
  countryCode: string | null;
  /** "Kemer, Antalya, Türkiye". */
  label: string;
};

export function parseWeatherPlace(raw: unknown): WeatherPlaceView | null {
  if (typeof raw !== "object" || raw === null) return null;
  const record = raw as Record<string, unknown>;
  const name = cleanPlaceText(record.name);
  if (!name || !isPlaceId(record.id)) return null;
  const region = cleanPlaceText(record.region);
  const countryCode = isCountryCode(record.countryCode) ? record.countryCode : null;
  return { id: record.id, name, region, countryCode, label: formatPlaceLabel({ name, region, countryCode }) };
}

/** GET/PUT cevabı: `{ location }`. Biçim beklenmedikse undefined (ekran okuma hatası gösterir; tahmin yazılmaz). */
export function parseWeatherLocationResponse(body: unknown): WeatherPlaceView | null | undefined {
  if (typeof body !== "object" || body === null || !("location" in body)) return undefined;
  const location = (body as { location: unknown }).location;
  if (location === null) return null;
  return parseWeatherPlace(location) ?? undefined;
}

/** Arama cevabı: geçersiz öğeler atlanır, kimlikle tekilleşir. Biçim beklenmedikse null. */
export function parsePlaceOptions(body: unknown): WeatherPlaceView[] | null {
  if (typeof body !== "object" || body === null) return null;
  const places = (body as { places?: unknown }).places;
  if (!Array.isArray(places)) return null;
  const seen = new Set<number>();
  const options: WeatherPlaceView[] = [];
  for (const item of places) {
    const view = parseWeatherPlace(item);
    if (!view || seen.has(view.id)) continue;
    seen.add(view.id);
    options.push(view);
  }
  return options;
}

/** Etiketin addan sonraki kısmı ("Antalya, Türkiye"); yoksa boş metin. Sonuç satırında adın altına yazılır. */
export function placeDetail(place: Pick<WeatherPlaceView, "name" | "label">): string {
  const prefix = `${place.name}, `;
  return place.label.startsWith(prefix) ? place.label.slice(prefix.length) : "";
}

export type WeatherRowView = {
  /** Satırın ikinci satırı: seçili şehir ya da kısa açıklama. */
  detail: string;
  /** Ekran okuyucuya detayın önüne eklenen durum ("Seçili şehir"). */
  srStatus: string | null;
  actionLabel: string;
  /** Birincil düğmenin erişilebilir adı (görünen etiket kısa kalır). */
  actionName: string;
  /** Şehir seçiliyse ikincil, sakin "Kaldır". */
  removable: boolean;
};

export const weatherServiceName = "Hava durumu";

export function weatherRowView(location: WeatherPlaceView | null): WeatherRowView {
  if (!location) {
    return {
      detail: "Şehir seçilmedi. Lumi'ye şehir adıyla da sorabilirsin.",
      srStatus: null,
      actionLabel: "Şehir seç",
      actionName: "Hava durumu için şehir seç",
      removable: false,
    };
  }
  return {
    detail: location.label,
    srStatus: "Seçili şehir",
    actionLabel: "Değiştir",
    actionName: `Hava durumu şehrini değiştir (şu an ${location.label})`,
    removable: true,
  };
}

export const PLACE_SEARCH_MIN_LENGTH = 2;
export const PLACE_SEARCH_MAX_LENGTH = 60;
export const PLACE_SEARCH_DEBOUNCE_MS = 300;

/** Arama alanının altındaki tek satırlık yardım metni (hata yokken); gerekmiyorsa null. */
export function placeSearchHint(state: { query: string; status: "idle" | "loading" | "ready" | "error"; count: number }) {
  if (state.query.trim().length < PLACE_SEARCH_MIN_LENGTH) return "Şehir ya da ilçe adını yaz.";
  if (state.status === "ready" && state.count === 0) return "Sonuç bulunamadı. Adı farklı yazmayı dene.";
  return null;
}

/** Ekran okuyucu için arama durumu (canlı bölge); değişmeyen durumda aynı metin döner (tekrar okunmaz). */
export function placeSearchAnnouncement(status: "idle" | "loading" | "ready" | "error", count: number): string {
  if (status !== "ready") return "";
  return count === 0 ? "Sonuç yok" : `${count} sonuç`;
}
