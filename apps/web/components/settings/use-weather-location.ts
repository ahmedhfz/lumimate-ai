"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ActionResult, LoadStatus } from "./use-settings-data";
import {
  PLACE_SEARCH_DEBOUNCE_MS,
  PLACE_SEARCH_MIN_LENGTH,
  parsePlaceOptions,
  parseWeatherLocationResponse,
  type WeatherPlaceView,
} from "./weather-location-model";

// Ayarlar → AI → Bağlantılar → Hava durumu: kayıtlı şehir (GET/PUT/DELETE /api/weather/location) ve şehir araması
// (GET /api/weather/places). Diğer AI verileri gibi yalnız AI sekmesi ilk açıldığında yüklenir ve sekme değişse de
// tutulur (kancayı SettingsScreen çağırır). Sunucunun hata metni yalnız arama ve kaydetmede gösterilir (kısa, Türkçe,
// bizim); okuma hatası satırda sabit metindir.

const locationEndpoint = "/api/weather/location";
const placesEndpoint = "/api/weather/places";
const networkError = "Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene.";

async function readJson(response: Response): Promise<unknown> {
  return response.json().catch(() => null);
}

function serverError(body: unknown, fallback: string): string {
  const error = (body as { error?: unknown } | null)?.error;
  return typeof error === "string" && error.trim() && error.length <= 120 ? error.trim() : fallback;
}

export function useWeatherLocation(enabled: boolean) {
  const [status, setStatus] = useState<LoadStatus>("loading");
  const [location, setLocation] = useState<WeatherPlaceView | null>(null);
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++requestRef.current;
    setStatus("loading");
    try {
      const response = await fetch(locationEndpoint, { cache: "no-store" });
      const parsed = response.ok ? parseWeatherLocationResponse(await readJson(response)) : undefined;
      if (requestId !== requestRef.current) return;
      if (parsed === undefined) throw new Error("weather location");
      setLocation(parsed);
      setStatus("ready");
    } catch {
      if (requestId !== requestRef.current) return;
      setStatus("error");
    }
  }, []);

  const [started, setStarted] = useState(false);
  useEffect(() => {
    if (!enabled || started) return;
    setStarted(true);
    void load();
  }, [enabled, started, load]);

  /** Seçilen yeri kaydeder (sunucu kimlikle yeniden çözer). Başarıda satır yeni şehri gösterir. */
  const save = useCallback(async (placeId: number): Promise<ActionResult<WeatherPlaceView>> => {
    let body: unknown;
    let response: Response;
    try {
      response = await fetch(locationEndpoint, {
        method: "PUT",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ placeId }),
      });
      body = await readJson(response);
    } catch {
      return { ok: false, error: networkError };
    }
    const saved = response.ok ? parseWeatherLocationResponse(body) : undefined;
    if (!saved) return { ok: false, error: serverError(body, "Şehir kaydedilemedi. Tekrar dene.") };
    requestRef.current += 1;
    setLocation(saved);
    setStatus("ready");
    return { ok: true, data: saved };
  }, []);

  /** Şehri kaldırır. */
  const remove = useCallback(async (): Promise<ActionResult> => {
    try {
      const response = await fetch(locationEndpoint, { method: "DELETE", cache: "no-store" });
      if (!response.ok) return { ok: false, error: serverError(await readJson(response), "Şehir kaldırılamadı. Tekrar dene.") };
    } catch {
      return { ok: false, error: networkError };
    }
    requestRef.current += 1;
    setLocation(null);
    setStatus("ready");
    return { ok: true, data: undefined };
  }, []);

  return { status, location, reload: load, save, remove };
}

export type WeatherLocationApi = ReturnType<typeof useWeatherLocation>;

export type PlaceSearchStatus = "idle" | "loading" | "ready" | "error";

/**
 * Şehir araması: yazıldıkça (300 ms bekleyip) sunucuya sorar; eski istek iptal edilir, geç gelen cevap yenisini ezmez.
 * 2 harften kısa sorguda istek atılmaz.
 */
type SearchOutcome = { key: string; status: "ready" | "error"; results: WeatherPlaceView[]; error: string };

export function usePlaceSearch() {
  const [query, setQuery] = useState("");
  const [attempt, setAttempt] = useState(0);
  // Son tamamlanan aramanın sonucu; anahtarı (sorgu + deneme) güncel sorguyla eşleşmiyorsa arama sürüyor demektir.
  const [outcome, setOutcome] = useState<SearchOutcome | null>(null);
  const trimmed = query.trim();
  const searchable = trimmed.length >= PLACE_SEARCH_MIN_LENGTH;
  const key = `${attempt}:${trimmed}`;

  useEffect(() => {
    if (!searchable) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`${placesEndpoint}?q=${encodeURIComponent(trimmed)}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const body = await readJson(response);
        if (controller.signal.aborted) return;
        const options = response.ok ? parsePlaceOptions(body) : null;
        setOutcome(
          options
            ? { key, status: "ready", results: options, error: "" }
            : { key, status: "error", results: [], error: serverError(body, "Şehirler aranamadı. Tekrar dene.") },
        );
      } catch {
        if (controller.signal.aborted) return;
        setOutcome({ key, status: "error", results: [], error: networkError });
      }
    }, PLACE_SEARCH_DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [key, searchable, trimmed]);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  const current = searchable && outcome?.key === key ? outcome : null;
  const status: PlaceSearchStatus = !searchable ? "idle" : current ? current.status : "loading";
  // Yeni arama sürerken önceki sonuçlar yerinde kalır (liste yazarken yanıp sönmesin); hata ve kısa sorguda boş.
  const results = !searchable ? [] : current ? current.results : outcome?.status === "ready" ? outcome.results : [];
  return { query, setQuery, status, results, error: current?.error ?? "", retry };
}
