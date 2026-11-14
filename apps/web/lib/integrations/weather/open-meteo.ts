// Open-Meteo istemcisi (yalnız sunucu; düz fetch, anahtarsız ücretsiz API). Geocoding: şehir arama ve kimlikle okuma;
// Forecast: günlük + saatlik tahmin. Sağlayıcı metni dışarı taşınmaz: hata `WeatherServiceError` (kısa kod, bizim
// Türkçe metnimiz), yer adları yalnız `cleanPlaceText` görünümüyle döner, sayılar doğrulanır.
//
// KOŞULLAR (https://open-meteo.com/en/terms, 2026-11-13'te okundu): ücretsiz API yalnız ticari olmayan kullanım içindir
// (abonelik ya da reklam yok); günde 10.000, saatte 5.000, dakikada 600, ayda 300.000 çağrı; IP ve uygulama başına
// uygulanır. 10'dan fazla değişken isteyen çağrı birden fazla sayılır (`X-RateLimit-Cost`): tahmin isteği tam 10
// değişkendir. Veri CC BY 4.0 (atıf: attribution.ts).
//
// ÖNBELLEK: Next veri önbelleği (`fetch(..., { next: { revalidate } })`); Vercel'de örnekler ve istekler arasında
// paylaşılır, yalnız 200 cevaplar saklanır. Anahtar URL'dir: koordinat 2 ondalık, parametre sırası sabit ve tarih
// aralığı URL'de olduğundan aynı şehir için gün içinde herkes aynı kaydı okur, gece yarısı anahtar kendiliğinden değişir.
// Node testinde `next` alanı yok sayılır.

import { cleanPlaceText, isCountryCode, isLatitude, isLongitude, isPlaceId, roundCoordinate, type WeatherPlace } from "./places.ts";

export const GEOCODING_SEARCH_URL = "https://geocoding-api.open-meteo.com/v1/search";
export const GEOCODING_GET_URL = "https://geocoding-api.open-meteo.com/v1/get";
export const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";

/** İstek başına zaman aşımı (arama + tahmin aracın 12 sn aşamasına sığar). */
export const WEATHER_REQUEST_TIMEOUT_MS = 5_000;
/** Tahmin 30 dakika önbellekte kalır (modeller saatlik güncellenir; bayat kayıt arka planda yenilenir). */
export const FORECAST_REVALIDATE_SECONDS = 1_800;
/** Yer bilgisi pek değişmez: arama ve kimlikle okuma 1 gün önbellekte kalır. */
export const GEOCODING_REVALIDATE_SECONDS = 86_400;
/** Bugün dahil kaç günlük tahmin istenir (bugün + 6 gün). */
export const FORECAST_DAYS = 7;

export const DAILY_VARIABLES = [
  "weather_code",
  "temperature_2m_max",
  "temperature_2m_min",
  "precipitation_probability_max",
  "precipitation_sum",
  "wind_speed_10m_max",
] as const;
export const HOURLY_VARIABLES = ["temperature_2m", "precipitation_probability", "weather_code", "wind_speed_10m"] as const;

export type WeatherRequestOptions = {
  fetch?: typeof fetch;
  /** Aracın aşama sinyali: iptal edilirse istek de iptal olur ve sinyalin nedeni fırlatılır. */
  signal?: AbortSignal;
  timeoutMs?: number;
};

/**
 * - unavailable: ağ hatası, zaman aşımı, 5xx ya da okunamayan cevap.
 * - rate_limited: 429 (ücretsiz kota ya da dakika sınırı).
 * - not_found: kimlikle okunan yer yok.
 * - invalid: sağlayıcı isteği reddetti (400; bizim hatamız, loglanır).
 */
export type WeatherServiceErrorCode = "unavailable" | "rate_limited" | "not_found" | "invalid";

const ERROR_TEXT: Record<WeatherServiceErrorCode, string> = {
  unavailable: "Hava durumu servisine şu an ulaşılamıyor.",
  rate_limited: "Hava durumu servisi şu an yoğun.",
  not_found: "Yer bulunamadı.",
  invalid: "Hava durumu isteği geçersiz.",
};

export class WeatherServiceError extends Error {
  readonly code: WeatherServiceErrorCode;
  readonly status?: number;

  constructor(code: WeatherServiceErrorCode, details: { status?: number; cause?: unknown } = {}) {
    super(ERROR_TEXT[code], details.cause === undefined ? undefined : { cause: details.cause });
    this.name = "WeatherServiceError";
    this.code = code;
    if (details.status !== undefined) this.status = details.status;
  }
}

export function isWeatherServiceError(value: unknown): value is WeatherServiceError {
  return value instanceof WeatherServiceError;
}

// ---------------------------------------------------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------------------------------------------------

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function getJson(
  url: string,
  revalidateSeconds: number,
  options: WeatherRequestOptions,
  statusCodes: { badRequest?: WeatherServiceErrorCode } = {},
): Promise<unknown> {
  const doFetch = options.fetch ?? globalThis.fetch;
  if (options.signal?.aborted) throw options.signal.reason;
  const timeoutSignal = AbortSignal.timeout(options.timeoutMs ?? WEATHER_REQUEST_TIMEOUT_MS);
  const signal = options.signal ? AbortSignal.any([timeoutSignal, options.signal]) : timeoutSignal;

  let response: Response;
  try {
    // `next` Next'in fetch eklentisidir (veri önbelleği); Node'un fetch'i bilmediği alanı yok sayar.
    response = await doFetch(url, {
      headers: { Accept: "application/json" },
      signal,
      next: { revalidate: revalidateSeconds },
    } as RequestInit);
  } catch (error) {
    if (options.signal?.aborted) throw options.signal.reason;
    throw new WeatherServiceError("unavailable", { cause: error });
  }

  if (response.status === 429) throw new WeatherServiceError("rate_limited", { status: 429 });
  if (response.status === 400) throw new WeatherServiceError(statusCodes.badRequest ?? "invalid", { status: 400 });
  if (!response.ok) throw new WeatherServiceError("unavailable", { status: response.status });

  try {
    return await response.json();
  } catch (error) {
    if (options.signal?.aborted) throw options.signal.reason;
    throw new WeatherServiceError("unavailable", { status: response.status, cause: error });
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Geocoding
// ---------------------------------------------------------------------------------------------------------------------

/** Arama sonucu: kayıtlı konumun alanları + sıralama için nüfus ve GeoNames özellik kodu (dışarı verilmez). */
export type PlaceCandidate = WeatherPlace & { population: number; featureCode: string | null };

/** Geocoding satırı → aday; ad temizlikten geçmezse ya da koordinat/kimlik geçersizse null. */
export function toPlaceCandidate(raw: unknown): PlaceCandidate | null {
  if (!isRecord(raw)) return null;
  const name = cleanPlaceText(raw.name);
  if (!name || !isPlaceId(raw.id) || !isLatitude(raw.latitude) || !isLongitude(raw.longitude)) return null;
  const population = typeof raw.population === "number" && Number.isFinite(raw.population) && raw.population > 0 ? raw.population : 0;
  const featureCode = typeof raw.feature_code === "string" && /^[A-Z0-9]{1,10}$/.test(raw.feature_code) ? raw.feature_code : null;
  return {
    id: raw.id,
    name,
    region: cleanPlaceText(raw.admin1),
    countryCode: isCountryCode(raw.country_code) ? raw.country_code : null,
    latitude: roundCoordinate(raw.latitude),
    longitude: roundCoordinate(raw.longitude),
    population,
    featureCode,
  };
}

/** Adaydan yalnız saklanan/gösterilen alanlar (nüfus ve özellik kodu düşer). */
export function toWeatherPlace(candidate: PlaceCandidate): WeatherPlace {
  const { id, name, region, countryCode, latitude, longitude } = candidate;
  return { id, name, region, countryCode, latitude, longitude };
}

export const MAX_PLACE_RESULTS = 10;

/**
 * Yer arar (Türkçe adlarla). "Ad, il" / "Ad, ülke" niteleyicisini Open-Meteo kendisi uygular. Temizlikten geçmeyen
 * satırlar atılır; sıra sağlayıcınınkidir (nüfus ağırlıklı). Sonuç yoksa boş dizi.
 */
export async function searchPlaces(
  query: string,
  options: WeatherRequestOptions & { count?: number } = {},
): Promise<PlaceCandidate[]> {
  const count = Math.min(Math.max(Math.trunc(options.count ?? MAX_PLACE_RESULTS), 1), MAX_PLACE_RESULTS);
  const url = `${GEOCODING_SEARCH_URL}?name=${encodeURIComponent(query)}&count=${count}&language=tr&format=json`;
  const body = await getJson(url, GEOCODING_REVALIDATE_SECONDS, options);
  if (!isRecord(body)) throw new WeatherServiceError("unavailable");
  if (body.results === undefined) return [];
  if (!Array.isArray(body.results)) throw new WeatherServiceError("unavailable");
  return body.results.flatMap((item) => {
    const candidate = toPlaceCandidate(item);
    return candidate ? [candidate] : [];
  });
}

/** Kimlikle yer okur (kaydederken sunucu istemcinin seçtiği kimliği yeniden çözer). Yoksa `not_found`. */
export async function getPlace(id: number, options: WeatherRequestOptions = {}): Promise<WeatherPlace> {
  if (!isPlaceId(id)) throw new WeatherServiceError("not_found");
  const url = `${GEOCODING_GET_URL}?id=${id}&language=tr&format=json`;
  // Bilinmeyen kimlik 400 "Location ID not found" döner.
  const body = await getJson(url, GEOCODING_REVALIDATE_SECONDS, options, { badRequest: "not_found" });
  const candidate = toPlaceCandidate(body);
  if (!candidate || candidate.id !== id) throw new WeatherServiceError("not_found");
  return toWeatherPlace(candidate);
}

// ---------------------------------------------------------------------------------------------------------------------
// Forecast
// ---------------------------------------------------------------------------------------------------------------------

export type DailyForecast = {
  /** YYYY-MM-DD (istenen saat diliminde). */
  date: string;
  weatherCode: number | null;
  maxC: number | null;
  minC: number | null;
  /** Günün en yüksek saatlik yağış olasılığı (%). */
  precipitationChance: number | null;
  precipitationMm: number | null;
  windMaxKmh: number | null;
};

export type HourlyForecast = {
  date: string;
  /** 0-23 (yerel saat). */
  hour: number;
  temperatureC: number | null;
  precipitationChance: number | null;
  weatherCode: number | null;
  windKmh: number | null;
};

export type Forecast = { days: DailyForecast[]; hours: HourlyForecast[] };

export type ForecastRequest = {
  latitude: number;
  longitude: number;
  /** Bugün (saat dilimine göre) ve son gün, dahil. */
  startDate: string;
  endDate: string;
  timeZone: string;
};

/** İsteğin URL'si: önbellek anahtarıdır, parametre sırası ve yuvarlama sabittir. */
export function forecastUrl(request: ForecastRequest): string {
  const params = [
    ["latitude", roundCoordinate(request.latitude).toFixed(2)],
    ["longitude", roundCoordinate(request.longitude).toFixed(2)],
    ["timezone", request.timeZone],
    ["start_date", request.startDate],
    ["end_date", request.endDate],
    ["daily", DAILY_VARIABLES.join(",")],
    ["hourly", HOURLY_VARIABLES.join(",")],
  ];
  return `${FORECAST_URL}?${params.map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join("&")}`;
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const HOUR_PATTERN = /^(\d{4}-\d{2}-\d{2})T(\d{2}):00$/;

function numberColumn(block: JsonRecord, key: string, length: number): (number | null)[] {
  const column = block[key];
  if (!Array.isArray(column) || column.length !== length) throw new WeatherServiceError("unavailable");
  return column.map((value) => (typeof value === "number" && Number.isFinite(value) ? value : null));
}

function timeColumn(block: unknown): string[] {
  if (!isRecord(block) || !Array.isArray(block.time) || block.time.some((value) => typeof value !== "string")) {
    throw new WeatherServiceError("unavailable");
  }
  return block.time as string[];
}

function codeOrNull(value: number | null): number | null {
  return value !== null && Number.isInteger(value) && value >= 0 && value <= 99 ? value : null;
}

/** Forecast cevabını doğrular ve sadeleştirir; beklenen biçimde değilse `unavailable`. */
export function parseForecast(body: unknown): Forecast {
  if (!isRecord(body) || !isRecord(body.daily) || !isRecord(body.hourly)) throw new WeatherServiceError("unavailable");

  const dailyTimes = timeColumn(body.daily);
  if (dailyTimes.some((time) => !DATE_PATTERN.test(time))) throw new WeatherServiceError("unavailable");
  const daily = Object.fromEntries(DAILY_VARIABLES.map((key) => [key, numberColumn(body.daily as JsonRecord, key, dailyTimes.length)]));
  const days: DailyForecast[] = dailyTimes.map((date, index) => ({
    date,
    weatherCode: codeOrNull(daily.weather_code[index]),
    maxC: daily.temperature_2m_max[index],
    minC: daily.temperature_2m_min[index],
    precipitationChance: daily.precipitation_probability_max[index],
    precipitationMm: daily.precipitation_sum[index],
    windMaxKmh: daily.wind_speed_10m_max[index],
  }));

  const hourlyTimes = timeColumn(body.hourly);
  const hourly = Object.fromEntries(HOURLY_VARIABLES.map((key) => [key, numberColumn(body.hourly as JsonRecord, key, hourlyTimes.length)]));
  const hours: HourlyForecast[] = hourlyTimes.map((time, index) => {
    const match = HOUR_PATTERN.exec(time);
    if (!match) throw new WeatherServiceError("unavailable");
    return {
      date: match[1],
      hour: Number(match[2]),
      temperatureC: hourly.temperature_2m[index],
      precipitationChance: hourly.precipitation_probability[index],
      weatherCode: codeOrNull(hourly.weather_code[index]),
      windKmh: hourly.wind_speed_10m[index],
    };
  });

  return { days, hours };
}

export async function fetchForecast(request: ForecastRequest, options: WeatherRequestOptions = {}): Promise<Forecast> {
  const body = await getJson(forecastUrl(request), FORECAST_REVALIDATE_SECONDS, options);
  return parseForecast(body);
}
