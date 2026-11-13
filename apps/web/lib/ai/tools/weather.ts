// Asistanın hava durumu aracı (`get_weather`, okuma). Kaynak Open-Meteo (anahtarsız ücretsiz API); istemci, yer arama ve
// şehir deposu `lib/integrations/weather/`.
//
// KARARLAR
//   - Konum: model yer adı verirse (kullanıcı "İzmir'de" dediyse) anlık aranır; vermezse kullanıcının Ayarlar › AI ›
//     Bağlantılar'da seçtiği şehir (`weather_locations`). İkisi de yoksa model kullanıcıya şehri sorar ya da Ayarlar'ı
//     gösterir (`weather_location_missing`). Cihaz konumu (GPS) hiç kullanılmaz.
//   - Kirlilik: araç `source: "external"` DEĞİLDİR, turu kirletmez; "yarın yağmur var, yürüyüşü öğlene alayım mı?"
//     akışındaki küçük yazmalar doğrudan kalır. Bunun için modele giden sonuç yalnız sayılardan, tarihlerden ve bizim
//     ürettiğimiz Türkçe metinlerden (WMO kodu → `codes.ts`, gün adları, notlar) kurulur. Tek harici metin yer adıdır ve
//     yalnız `cleanPlaceText` görünümüyle girer (harf/boşluk/tire/kesme/nokta, en çok 48 karakter ve 6 kelime; uymayan
//     ad reddedilir). Ülke adı sağlayıcıdan değil ISO kodundan (`Intl`) gelir. Sağlayıcının hata metni hiç taşınmaz.
//   - Önbellek: tahmin her zaman aynı pencere için istenir (bugün + 6 gün, 2 ondalık koordinat): aynı şehir için gün
//     içinde bütün kullanıcılar ve turlar Next veri önbelleğindeki aynı kaydı (30 dk) okur; araç istenen günleri keser.
//   - Zaman dilimi turun `timeZone`'udur (Europe/Istanbul): "bugün", günlük özetler ve saatler o dilimdedir.

import { addDaysToDateKey, type TaskDateKey } from "@lumimate/shared";
import { fail, ok, type AnyToolDefinition, type Json, type JsonObject, type ReadToolDefinition, type Result, type ToolDb } from "./types.ts";
import { dateKey, invalidInput, object, optional, string } from "./validate.ts";
import { describeWeatherCode, mostSevereWeatherCode } from "../../integrations/weather/codes.ts";
import {
  FORECAST_DAYS,
  fetchForecast,
  isWeatherServiceError,
  type DailyForecast,
  type Forecast,
  type HourlyForecast,
  type WeatherRequestOptions,
} from "../../integrations/weather/open-meteo.ts";
import { countryName, normalizePlaceQuery, type WeatherPlace } from "../../integrations/weather/places.ts";
import {
  DEFAULT_PREFERRED_COUNTRY,
  rankPlaces,
  sameNameAlternatives,
  searchPlaceCandidates,
  splitPlaceQuery,
} from "../../integrations/weather/search.ts";
import { readWeatherLocation, type WeatherDb } from "../../integrations/weather/store.ts";

// =====================================================================================================================
// Bağımlılıklar
// =====================================================================================================================

export type WeatherToolDeps = {
  readLocation: (db: ToolDb, userId: string, options: { signal?: AbortSignal }) => Promise<WeatherPlace | null>;
  searchPlaceCandidates: typeof searchPlaceCandidates;
  fetchForecast: typeof fetchForecast;
  /** Her isteğe eklenir (testte sahte `fetch`); `signal` aşamanın sinyalidir. */
  requestOptions: Omit<WeatherRequestOptions, "signal">;
};

const DEFAULT_DEPS: WeatherToolDeps = {
  readLocation: (db, userId, options) => readWeatherLocation(db as WeatherDb, userId, options),
  searchPlaceCandidates,
  fetchForecast,
  requestOptions: {},
};

/** Arama (≤5 sn) + tahmin (≤5 sn) + DB okuması aynı aşamada art arda gelebilir. */
const TOOL_TIMEOUT_MS = 12_000;
/** Tarih verilmezse bugün ve sonraki iki gün. */
const DEFAULT_SPAN_DAYS = 3;
const MAX_ALTERNATIVES = 3;

// =====================================================================================================================
// Girdi
// =====================================================================================================================

const input = object({
  location: optional(
    string({
      max: 80,
      description:
        "Yalnız yer adı, eksiz: 'İzmir', 'Kadıköy', 'Paris'. Kullanıcının söylediği adı olduğu gibi yaz; il ya da ülkeyi " +
        "yalnız kullanıcı söylediyse ekle ('Kemer, Antalya'), kendin tahmin edip ekleme (aynı adlı yerler otherMatches " +
        "olarak döner). Kullanıcı başka bir yer söylemediyse verme (kayıtlı şehir kullanılır)",
    }),
  ),
  from: optional(dateKey({ description: "İlk gün; yoksa bugün" })),
  to: optional(dateKey({ description: "Son gün (dahil); yoksa from, ikisi de yoksa bugün + 2 gün. En geç bugün + 6 gün" })),
  hourly_date: optional(
    dateKey({
      description:
        "Bu günün 3 saatlik ayrıntısı da gelsin: saat önemliyse ('öğleden sonra yağar mı', 'yürüyüşe hangi saatte'). " +
        "Bugün ile bugün + 6 gün arası",
    }),
  ),
});

type WeatherParams = { location?: string; from?: TaskDateKey; to?: TaskDateKey; hourly_date?: TaskDateKey };

function validateWeather(raw: unknown): Result<WeatherParams> {
  const parsed = input.parse(raw);
  if (!parsed.ok) return parsed;
  const { location, from, to, hourly_date } = parsed.value;

  let place: string | undefined;
  if (location !== undefined) {
    const normalized = normalizePlaceQuery(location);
    if (!normalized) return invalidInput("location", "yalnız yer adı olmalı (2-60 karakter), ör. 'İzmir' ya da 'Kemer, Antalya'.");
    place = normalized;
  }
  if (from && to && to < from) return invalidInput("to", "from'dan önce olamaz.");

  return ok({
    ...(place ? { location: place } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(hourly_date ? { hourly_date } : {}),
  });
}

// =====================================================================================================================
// Zaman
// =====================================================================================================================

const localFormats = new Map<string, Intl.DateTimeFormat>();

/** Turun anının verilen saat dilimindeki günü ve saati (0-23). */
export function localDayAndHour(now: Date, timeZone: string): { date: TaskDateKey; hour: number } {
  let format = localFormats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hourCycle: "h23",
    });
    localFormats.set(timeZone, format);
  }
  const parts = Object.fromEntries(format.formatToParts(now).map((part) => [part.type, part.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}` as TaskDateKey, hour: Number(parts.hour) % 24 };
}

const WEEKDAY_FORMAT = new Intl.DateTimeFormat("tr-TR", { weekday: "long", timeZone: "UTC" });

function weekdayOf(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  return WEEKDAY_FORMAT.format(Date.UTC(year, month - 1, day));
}

const pad = (hour: number) => `${String(hour).padStart(2, "0")}:00`;

// =====================================================================================================================
// Sonuç görünümü (yalnız sayı, tarih ve bizim metnimiz)
// =====================================================================================================================

const whole = (value: number | null) => (value === null ? null : Math.round(value));
const oneDecimal = (value: number | null) => (value === null ? null : Math.round(value * 10) / 10);

/** null/undefined alanları atar: model yalnız bilinen değeri görür. */
function compact(record: Record<string, Json | undefined | null>): JsonObject {
  const output: JsonObject = {};
  for (const [key, value] of Object.entries(record)) {
    if (value !== null && value !== undefined) output[key] = value;
  }
  return output;
}

function relativeDay(date: string, today: TaskDateKey): string | null {
  if (date === today) return "bugün";
  if (date === addDaysToDateKey(today, 1)) return "yarın";
  return null;
}

function dayView(day: DailyForecast, today: TaskDateKey): JsonObject {
  return compact({
    date: day.date,
    weekday: weekdayOf(day.date),
    relative: relativeDay(day.date, today),
    condition: describeWeatherCode(day.weatherCode),
    minC: whole(day.minC),
    maxC: whole(day.maxC),
    precipitationChancePercent: whole(day.precipitationChance),
    precipitationMm: oneDecimal(day.precipitationMm),
    windMaxKmh: whole(day.windMaxKmh),
  });
}

function maxOf(values: (number | null)[]): number | null {
  const known = values.filter((value): value is number => value !== null);
  return known.length > 0 ? Math.max(...known) : null;
}

function minOf(values: (number | null)[]): number | null {
  const known = values.filter((value): value is number => value !== null);
  return known.length > 0 ? Math.min(...known) : null;
}

/** Günün 3 saatlik blokları (00-03 … 21-24); bugünse bitmiş bloklar atlanır. */
function hourlyView(hours: readonly HourlyForecast[], date: TaskDateKey, today: TaskDateKey, currentHour: number): JsonObject {
  const blocks: JsonObject[] = [];
  for (let start = 0; start < 24; start += 3) {
    if (date === today && start + 3 <= currentHour) continue;
    const slice = hours.filter((hour) => hour.date === date && hour.hour >= start && hour.hour < start + 3);
    if (slice.length === 0) continue;
    blocks.push(
      compact({
        from: pad(start),
        to: pad(start + 3),
        condition: describeWeatherCode(mostSevereWeatherCode(slice.map((hour) => hour.weatherCode))),
        minC: whole(minOf(slice.map((hour) => hour.temperatureC))),
        maxC: whole(maxOf(slice.map((hour) => hour.temperatureC))),
        precipitationChancePercent: whole(maxOf(slice.map((hour) => hour.precipitationChance))),
        windMaxKmh: whole(maxOf(slice.map((hour) => hour.windKmh))),
      }),
    );
  }
  return { date, weekday: weekdayOf(date), blocks };
}

function nowView(hours: readonly HourlyForecast[], today: TaskDateKey, currentHour: number): JsonObject | null {
  const entry = hours.find((hour) => hour.date === today && hour.hour === currentHour);
  if (!entry || entry.temperatureC === null) return null;
  return compact({ hour: pad(currentHour), temperatureC: whole(entry.temperatureC), condition: describeWeatherCode(entry.weatherCode) });
}

function placeView(place: Pick<WeatherPlace, "name" | "region" | "countryCode">): JsonObject {
  return compact({ name: place.name, region: place.region, country: countryName(place.countryCode) });
}

// =====================================================================================================================
// Hatalar
// =====================================================================================================================

function providerFailure(error: unknown): Result<never> {
  if (!isWeatherServiceError(error)) throw error;
  console.error("[ai-tools] get_weather.provider_failed", error.code, error.status ?? "");
  return error.code === "rate_limited"
    ? fail("weather_rate_limited", "Hava durumu servisi şu an yoğun; biraz sonra yeniden dene.")
    : fail("weather_unavailable", "Hava durumu servisine şu an ulaşılamıyor; biraz sonra yeniden dene.");
}

// =====================================================================================================================
// Araç
// =====================================================================================================================

type ResolvedLocation = { place: WeatherPlace; source: "saved_city" | "search"; alternatives: WeatherPlace[] };

export function createWeatherTools(overrides: Partial<WeatherToolDeps> = {}): AnyToolDefinition[] {
  const deps: WeatherToolDeps = { ...DEFAULT_DEPS, ...overrides };

  async function resolveLocation(
    params: WeatherParams,
    db: ToolDb,
    userId: string,
    signal: AbortSignal,
  ): Promise<Result<ResolvedLocation>> {
    if (params.location) {
      // Kayıtlı şehrin ülkesi aynı adlı yerler arasında tercih edilir; okunamazsa Türkiye (sonuç yine çalışır).
      const [searched, saved] = await Promise.all([
        deps
          .searchPlaceCandidates(params.location, { ...deps.requestOptions, signal })
          .then((candidates) => ({ ok: true as const, candidates }), (error: unknown) => ({ ok: false as const, error })),
        deps.readLocation(db, userId, { signal }).catch(() => null),
      ]);
      if (!searched.ok) {
        if (signal.aborted) throw signal.reason;
        return providerFailure(searched.error);
      }
      const ranked = rankPlaces(
        searched.candidates,
        splitPlaceQuery(params.location).name,
        saved?.countryCode ?? DEFAULT_PREFERRED_COUNTRY,
      );
      const best = ranked[0];
      if (!best) {
        return fail(
          "weather_place_not_found",
          "Bu adla bir yer bulunamadı; kullanıcıdan şehir ya da ilçe adını (gerekirse 'ilçe, il' biçiminde) netleştirmesini iste.",
        );
      }
      return ok({ place: best, source: "search", alternatives: sameNameAlternatives(ranked, MAX_ALTERNATIVES) });
    }

    let saved: WeatherPlace | null;
    try {
      saved = await deps.readLocation(db, userId, { signal });
    } catch (error) {
      if (signal.aborted) throw signal.reason;
      console.error("[ai-tools] get_weather.location_read_failed", error instanceof Error ? error.name : typeof error);
      return fail(
        "weather_location_unavailable",
        "Kayıtlı şehir okunamadı; kullanıcıdan şehir adını iste ya da biraz sonra yeniden dene.",
      );
    }
    if (!saved) {
      return fail(
        "weather_location_missing",
        "Kayıtlı şehir yok. Kullanıcıya hangi şehir için bakacağını sor; isterse şehrini Ayarlar › AI › Bağlantılar › " +
          "Hava durumu'ndan seçebilir.",
      );
    }
    return ok({ place: saved, source: "saved_city", alternatives: [] });
  }

  const getWeatherTool: ReadToolDefinition<WeatherParams> = {
    name: "get_weather",
    version: 1,
    description:
      "Hava durumu tahmini (Open-Meteo): bugünden en fazla 6 gün sonrasına kadar günlük özet (durum, en düşük/en yüksek " +
      "°C, yağış olasılığı % ve miktarı mm, en kuvvetli rüzgâr km/sa), bugün için şu anki saat ve istenirse bir günün 3 " +
      "saatlik ayrıntısı. Konum verilmezse kullanıcının Ayarlar'da seçtiği şehir kullanılır; kullanıcı başka bir yer " +
      "söylerse location'a yalnız yer adını yaz. Tarihleri bugüne göre YYYY-MM-DD'ye çevir (Europe/Istanbul). Sonuç " +
      "tahmindir: kesin konuşma, yağışı olasılığıyla söyle. Arama yapıldıysa hangi yere baktığını söyle; otherMatches " +
      "varsa kullanıcı onlardan birini kastetmiş olabilir, bunu kısaca belirt. Planlama önerisinde kullanabilirsin; " +
      "görevi kullanıcı istemeden taşıma ya da değiştirme.",
    inputSchema: input.schema,
    kind: "read",
    effect: "internal",
    domain: "weather",
    timeoutMs: TOOL_TIMEOUT_MS,
    validate: validateWeather,
    async run(params, ctx) {
      const { date: today, hour: currentHour } = localDayAndHour(ctx.now, ctx.timeZone);
      const lastDay = addDaysToDateKey(today, FORECAST_DAYS - 1);
      const from = params.from ?? today;
      const to = params.to ?? (params.from ? params.from : addDaysToDateKey(today, DEFAULT_SPAN_DAYS - 1));

      const outOfRange = (date: string) => date < today || date > lastDay;
      if (outOfRange(from) || outOfRange(to) || (params.hourly_date && outOfRange(params.hourly_date))) {
        return fail(
          "weather_out_of_range",
          `Tahmin yalnız ${today} ile ${lastDay} arası için var; geçmiş günler ve daha ilerisi için tahmin verilemez.`,
        );
      }
      if (to < from) return invalidInput("to", "from'dan önce olamaz.");

      const location = await resolveLocation(params, ctx.db, ctx.userId, ctx.signal);
      if (!location.ok) return location;
      const { place, source, alternatives } = location.value;

      let forecast: Forecast;
      try {
        forecast = await deps.fetchForecast(
          { latitude: place.latitude, longitude: place.longitude, startDate: today, endDate: lastDay, timeZone: ctx.timeZone },
          { ...deps.requestOptions, signal: ctx.signal },
        );
      } catch (error) {
        if (ctx.signal.aborted) throw ctx.signal.reason;
        return providerFailure(error);
      }

      const days = forecast.days.filter((day) => day.date >= from && day.date <= to).map((day) => dayView(day, today));
      if (days.length === 0) {
        console.error("[ai-tools] get_weather.days_missing");
        return fail("weather_unavailable", "Hava durumu servisine şu an ulaşılamıyor; biraz sonra yeniden dene.");
      }
      const now = from === today ? nowView(forecast.hours, today, currentHour) : null;
      const hourly = params.hourly_date ? hourlyView(forecast.hours, params.hourly_date, today, currentHour) : null;

      return ok({
        location: {
          ...placeView(place),
          source,
          ...(alternatives.length > 0 ? { otherMatches: alternatives.map(placeView) } : {}),
        },
        timeZone: ctx.timeZone,
        ...(now ? { now } : {}),
        days,
        ...(hourly ? { hourly } : {}),
      });
    },
  };

  return [getWeatherTool];
}

/** Uygulamanın hava durumu araçları (registry.ts bunları `...WEATHER_TOOLS` ile ekler). */
export const WEATHER_TOOLS: AnyToolDefinition[] = createWeatherTools();
