/**
 * Kullanıcının hava durumu şehri: `public.weather_locations` (migration `20261113100000_add_weather_locations.sql`).
 * Okuma tablodan (RLS: yalnız kendi satırı), yazma `save_weather_location` / `delete_weather_location` RPC'leriyle;
 * hepsi kullanıcının çerezli oturumuyla (service-role yok). Satırda yalnız şehir düzeyi bilgi durur: ad, il, ülke kodu
 * ve 2 ondalığa yuvarlanmış koordinat.
 *
 * Okunan satır yeniden temizlenir (`cleanPlaceText`): kullanıcı RPC'yi Data API'den doğrudan çağırıp başka metin
 * yazabilir; model ve arayüz yine yalnız kurala uyan adı görür. Uymayan satır "kayıtlı şehir yok" sayılır.
 * DB hatasında yalnız Postgres/PostgREST hata KODU loglanır.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@lumimate/shared";
import { cleanPlaceText, isCountryCode, isLatitude, isLongitude, isPlaceId, roundCoordinate, type WeatherPlace } from "./places.ts";

export type WeatherDb = SupabaseClient<Database>;

export class WeatherStoreError extends Error {
  readonly operation: string;
  readonly dbCode: string | null;

  constructor(operation: string, dbCode: string | null) {
    super(`Weather location store operation failed: ${operation}`);
    this.name = "WeatherStoreError";
    this.operation = operation;
    this.dbCode = dbCode;
  }
}

function storeError(operation: string, error: { code?: unknown } | null | undefined): WeatherStoreError {
  const dbCode = error && typeof error.code === "string" ? error.code : null;
  console.error("[weather] store_failed", { operation, code: dbCode });
  return new WeatherStoreError(operation, dbCode);
}

function toNumber(value: unknown): number | null {
  const number = typeof value === "string" && value.trim() ? Number(value) : value;
  return typeof number === "number" && Number.isFinite(number) ? number : null;
}

/** Satır → konum; kurala uymayan satır için null. */
export function parseStoredLocation(row: unknown): WeatherPlace | null {
  if (typeof row !== "object" || row === null) return null;
  const record = row as Record<string, unknown>;
  const id = toNumber(record.place_id);
  const latitude = toNumber(record.latitude);
  const longitude = toNumber(record.longitude);
  const name = cleanPlaceText(record.name);
  if (!name || !isPlaceId(id) || !isLatitude(latitude) || !isLongitude(longitude)) return null;
  return {
    id,
    name,
    region: cleanPlaceText(record.region),
    countryCode: isCountryCode(record.country_code) ? record.country_code : null,
    latitude: roundCoordinate(latitude),
    longitude: roundCoordinate(longitude),
  };
}

const LOCATION_COLUMNS = "place_id,name,region,country_code,latitude,longitude";

/** Oturum sahibinin şehri; yoksa null. */
export async function readWeatherLocation(
  db: WeatherDb,
  userId: string,
  options: { signal?: AbortSignal } = {},
): Promise<WeatherPlace | null> {
  let query = db.from("weather_locations").select(LOCATION_COLUMNS).eq("user_id", userId);
  if (options.signal) query = query.abortSignal(options.signal);
  const { data, error } = await query.maybeSingle();
  if (error) throw storeError("read", error);
  if (!data) return null;
  const location = parseStoredLocation(data);
  if (!location) console.error("[weather] stored_location_invalid");
  return location;
}

/** Şehri kaydeder (yoksa ekler, varsa değiştirir). Girdi `getPlace` ile sağlayıcıdan yeniden çözülmüş olmalıdır. */
export async function saveWeatherLocation(db: WeatherDb, place: WeatherPlace): Promise<void> {
  const { error } = await db.rpc("save_weather_location", {
    p_place_id: place.id,
    p_name: place.name,
    p_latitude: roundCoordinate(place.latitude),
    p_longitude: roundCoordinate(place.longitude),
    p_region: place.region,
    p_country_code: place.countryCode,
  });
  if (error) throw storeError("save", error);
}

/** Şehri siler; satır vardıysa true. */
export async function deleteWeatherLocation(db: WeatherDb): Promise<boolean> {
  const { data, error } = await db.rpc("delete_weather_location");
  if (error) throw storeError("delete", error);
  return data === true;
}
