// Sahte Open-Meteo (geocoding arama, kimlikle okuma, tahmin) `fetch`'i. Gerçek cevap biçimini taklit eder (2026-11-13'te
// gerçek API'den alınan örneklerle aynı alanlar). Ağa gidilmez; çağrılar `calls`'ta (URL ve `next` önbellek seçeneği).

function json(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

export const PLACES = {
  izmir: {
    id: 311046,
    name: "İzmir",
    latitude: 38.41273,
    longitude: 27.13838,
    elevation: 122,
    feature_code: "PPLA",
    country_code: "TR",
    admin1_id: 311044,
    timezone: "Europe/Istanbul",
    population: 2938292,
    country_id: 298795,
    country: "Türkiye Cumhuriyeti",
    admin1: "İzmir",
  },
  kemerovo: {
    id: 1503901,
    name: "Kemerovo",
    latitude: 55.35417,
    longitude: 86.10435,
    feature_code: "PPLA",
    country_code: "RU",
    population: 558973,
    country: "Rusya",
    admin1: "Kemerovo Oblast",
  },
  kemerBurdur: {
    id: 308217,
    name: "Kemer",
    latitude: 37.35222,
    longitude: 30.06306,
    feature_code: "PPLA2",
    country_code: "TR",
    population: 2217,
    country: "Türkiye Cumhuriyeti",
    admin1: "Burdur",
  },
  kemerMugla: {
    id: 308219,
    name: "Kemer",
    latitude: 36.6481,
    longitude: 29.3591,
    feature_code: "PPLA3",
    country_code: "TR",
    country: "Türkiye Cumhuriyeti",
    admin1: "Muğla",
  },
  burhaniye: {
    id: 320369,
    name: "Burhaniye",
    latitude: 39.50041,
    longitude: 26.97269,
    feature_code: "PPLA2",
    country_code: "TR",
    population: 38083,
    country: "Türkiye Cumhuriyeti",
    admin1: "Balıkesir",
  },
  kemerAntalya: {
    id: 308220,
    name: "Kemer",
    latitude: 36.59778,
    longitude: 30.56056,
    feature_code: "PPL",
    country_code: "TR",
    population: 17300,
    country: "Türkiye Cumhuriyeti",
    admin1: "Antalya",
  },
  paris: {
    id: 2988507,
    name: "Paris",
    latitude: 48.85341,
    longitude: 2.3488,
    feature_code: "PPLC",
    country_code: "FR",
    population: 2138551,
    country: "Fransa",
    admin1: "Île-de-France",
  },
};

/** Sağlayıcının sırası (nüfus ağırlıklı önek eşleşmesi): gerçek "Kemer" araması bu sırayla döndü. */
export const DEFAULT_SEARCHES = {
  "İzmir": [PLACES.izmir],
  Izmir: [PLACES.izmir],
  Kemer: [PLACES.kemerovo, PLACES.kemerBurdur, PLACES.kemerMugla, PLACES.burhaniye, PLACES.kemerAntalya],
  "Kemer, Antalya": [PLACES.kemerAntalya, { ...PLACES.kemerAntalya, id: 308213, latitude: 38.10618, longitude: 31.67249, population: 0 }],
  Paris: [PLACES.paris],
  "Paris, FR": [],
};

function addDays(date, amount) {
  const [year, month, day] = date.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + amount));
  return next.toISOString().slice(0, 10);
}

/**
 * Tahmin cevabı: start..end her gün için günlük değerler ve 24 saatlik değerler. İkinci gün (yarın) öğleden sonra
 * yağmurlu (15-21 arası %70-90, kod 63), diğer günler parçalı bulutlu.
 */
export function forecastBody({ startDate, endDate, latitude = 38.37, longitude = 27.12 } = {}) {
  const days = [];
  for (let date = startDate; date <= endDate; date = addDays(date, 1)) days.push(date);
  const rainy = (index) => index === 1;
  const hourly = { time: [], temperature_2m: [], precipitation_probability: [], weather_code: [], wind_speed_10m: [] };
  days.forEach((date, index) => {
    for (let hour = 0; hour < 24; hour += 1) {
      hourly.time.push(`${date}T${String(hour).padStart(2, "0")}:00`);
      hourly.temperature_2m.push(12 + Math.round(8 * Math.sin(((hour - 6) / 24) * Math.PI * 2) * 10) / 10 + index);
      const wet = rainy(index) && hour >= 15 && hour < 21;
      hourly.precipitation_probability.push(wet ? 70 + (hour - 15) * 4 : 5);
      hourly.weather_code.push(wet ? 63 : hour % 2 ? 2 : 1);
      hourly.wind_speed_10m.push(10 + hour / 2);
    }
  });
  return {
    latitude,
    longitude,
    generationtime_ms: 0.5,
    utc_offset_seconds: 10800,
    timezone: "Europe/Istanbul",
    timezone_abbreviation: "GMT+3",
    elevation: 174,
    hourly_units: { time: "iso8601", temperature_2m: "°C" },
    hourly,
    daily_units: { time: "iso8601" },
    daily: {
      time: days,
      weather_code: days.map((_, index) => (rainy(index) ? 63 : 2)),
      temperature_2m_max: days.map((_, index) => 20.6 + index),
      temperature_2m_min: days.map((_, index) => 11.4 + index),
      precipitation_probability_max: days.map((_, index) => (rainy(index) ? 90 : 10)),
      precipitation_sum: days.map((_, index) => (rainy(index) ? 6.34 : 0)),
      wind_speed_10m_max: days.map((_, index) => 21.7 + index),
    },
  };
}

/**
 * @param {{ searches?: Record<string, object[]>, places?: Record<number, object>, forecast?: (params: URLSearchParams) => Response | object, respond?: (url: URL) => Response | Promise<Response> | null }} options
 */
export function createOpenMeteoFetch({ searches = DEFAULT_SEARCHES, places, forecast, respond } = {}) {
  const calls = [];
  const byId = places ?? Object.fromEntries(Object.values(PLACES).map((place) => [place.id, place]));

  async function fakeFetch(input, init = {}) {
    const url = new URL(typeof input === "string" ? input : input.url);
    calls.push({ url: url.toString(), next: init.next ?? null, hasSignal: Boolean(init.signal) });
    if (init.signal?.aborted) throw init.signal.reason;

    const custom = respond?.(url, init);
    if (custom) return custom;

    if (url.host === "geocoding-api.open-meteo.com" && url.pathname === "/v1/search") {
      const results = searches[url.searchParams.get("name")] ?? [];
      return json(200, results.length ? { results, generationtime_ms: 0.2 } : { generationtime_ms: 0.1 });
    }
    if (url.host === "geocoding-api.open-meteo.com" && url.pathname === "/v1/get") {
      const place = byId[Number(url.searchParams.get("id"))];
      return place ? json(200, place) : json(400, { reason: "Location ID not found.", error: true });
    }
    if (url.host === "api.open-meteo.com" && url.pathname === "/v1/forecast") {
      if (forecast) {
        const result = forecast(url.searchParams);
        return result instanceof Response ? result : json(200, result);
      }
      return json(
        200,
        forecastBody({ startDate: url.searchParams.get("start_date"), endDate: url.searchParams.get("end_date") }),
      );
    }
    return json(404, { error: true, reason: "unknown" });
  }

  return { fetch: fakeFetch, calls };
}

/** Sinyal iptal edilene kadar bekleyen fetch (zaman aşımı testi). */
export function hangingFetch(input, init = {}) {
  return new Promise((_, reject) => {
    init.signal?.addEventListener("abort", () => reject(init.signal.reason), { once: true });
  });
}

export { json as jsonResponse };
