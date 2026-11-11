"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { DataResult, NutritionWeekDay, TaskDateKey } from "@lumimate/shared";
import { fetchNutritionWeek, fetchWeightLogs } from "@/lib/features/nutrition/services/client";
import {
  nutritionWeekEnd,
  nutritionWeekNav,
  shiftNutritionWeek,
  weightTrendRange,
  type WeightLogPoint,
} from "@/lib/features/nutrition/weekly";
import { isOnline, onReconnect } from "@/lib/offline/connectivity";
import { readCache, writeCache } from "@/lib/offline/read-cache";
import { useReportDataAge } from "@/lib/offline/use-offline";
import { createClient } from "@/lib/supabase/client";

/** Önceden okunan komşu hafta bu süreden yeniyse yeniden okunmaz (seçilince yine arka planda tazelenir). */
const PREFETCH_FRESH_MS = 30_000;

export type NutritionWeekBundle = {
  weekStart: TaskDateKey;
  /** `get_nutrition_week` (haftanın Pazar'ıyla): yedi günün kalori ve kalem sayısı. */
  days: NutritionWeekDay[];
  /** Eğilim aralığındaki kilo kayıtları (`weightTrendRange`); okunamadıysa null (kilo kartı ayrıca bildirir). */
  weights: WeightLogPoint[] | null;
};

type Cached = { data: NutritionWeekBundle; fetchedAt: number };

type WeekState = {
  /** `data`nın anahtarı (hafta + kilo aralığı). */
  dataKey: string | null;
  data: NutritionWeekBundle | null;
  loading: boolean;
  error: string;
  /** Verinin sunucudan alındığı an; `stale`: okuma düştü ya da veri önbellekten. */
  syncedAt: number | null;
  stale: boolean;
};

// Kilo aralığı bugüne göre değiştiği için (eğilim penceresi) anahtar ikisini de taşır.
function bundleKey(weekStart: TaskDateKey, todayKey: TaskDateKey) {
  return `${weekStart}|${weightTrendRange(weekStart, todayKey).from}`;
}

async function fetchWeekBundle(weekStart: TaskDateKey, todayKey: TaskDateKey): Promise<DataResult<NutritionWeekBundle>> {
  try {
    const supabase = createClient();
    const { from, to } = weightTrendRange(weekStart, todayKey);
    const [days, weights] = await Promise.all([
      fetchNutritionWeek(supabase, nutritionWeekEnd(weekStart)),
      fetchWeightLogs(supabase, from, to),
    ]);
    if (days.status !== "ready") return days;
    return { status: "ready", data: { weekStart, days: days.data, weights: weights.status === "ready" ? weights.data : null } };
  } catch {
    return { status: "error", error: "Haftalık özet alınamadı." };
  }
}

/**
 * Beslenme'nin hafta görünümünün verisi: seçili haftanın kalori günleri ve 12 haftalık kilo kayıtları. Gün hook'unun
 * (use-nutrition-day.ts) kalıbı: okumalar sayaçla eşlenir (geç dönen eski cevap yeni haftayı ezmez); `data` yalnız seçili
 * haftanınsa döner, değilse hafta okunurken son okunan hafta `previous` ile verilir (ekran soluk gösterir). Okunan hafta
 * önbelleğe girer; seçilince hemen gösterilir ve arka planda tazelenir. Görünen hafta okununca komşu haftalar önceden
 * okunur. `enabled` kapalıyken (gün görünümü) okuma yapılmaz; açılınca önbellekteki hafta gösterilir ve tazelenir
 * (gün görünümündeki yazmalar haftaya yansır). `reload` önbelleği boşaltır (kilo kaydından sonra).
 */
export function useNutritionWeek({ weekStart, todayKey, enabled }: { weekStart: TaskDateKey; todayKey: TaskDateKey; enabled: boolean }) {
  const cacheRef = useRef(new Map<string, Cached>());
  // Her `reload`da artar: önceki okumalar önbelleğe eski veri koymaz.
  const generation = useRef(0);
  const latestRequest = useRef(0);
  const prefetching = useRef(new Set<string>());
  const targetRef = useRef({ weekStart, todayKey });
  const [state, setState] = useState<WeekState>({ dataKey: null, data: null, loading: enabled, error: "", syncedAt: null, stale: false });

  const prefetchNeighbors = useCallback((start: TaskDateKey, today: TaskDateKey) => {
    const { canGoBack, canGoForward } = nutritionWeekNav(start, today);
    const neighbors = [
      canGoBack ? shiftNutritionWeek(start, -1, today) : null,
      canGoForward ? shiftNutritionWeek(start, 1, today) : null,
    ].filter((key): key is TaskDateKey => key !== null && key !== start);
    const now = performance.now();
    for (const neighbor of neighbors) {
      const key = bundleKey(neighbor, today);
      const cached = cacheRef.current.get(key);
      if ((cached && now - cached.fetchedAt < PREFETCH_FRESH_MS) || prefetching.current.has(key)) continue;
      prefetching.current.add(key);
      const startedGeneration = generation.current;
      const fetchedAt = performance.now();
      void fetchWeekBundle(neighbor, today)
        .then((result) => {
          if (result.status === "ready" && startedGeneration === generation.current) {
            cacheRef.current.set(key, { data: result.data, fetchedAt });
          }
        })
        .finally(() => prefetching.current.delete(key));
    }
  }, []);

  const load = useCallback(
    async (start: TaskDateKey, today: TaskDateKey) => {
      const key = bundleKey(start, today);
      const request = ++latestRequest.current;
      const startedGeneration = generation.current;
      const fetchedAt = performance.now();
      // Önbellek (lib/offline/read-cache.ts): hafta henüz gösterilmiyorsa cihazdaki son hâli ağ cevabından önce gelir.
      let networkDone = false;
      const cached = readCache<NutritionWeekBundle>(`nutrition:weekBundle:${key}`);
      void cached.then((entry) => {
        if (!entry || networkDone || request !== latestRequest.current) return;
        setState((current) =>
          current.dataKey === key ? current : { dataKey: key, data: entry.data, loading: false, error: "", syncedAt: entry.savedAt, stale: false },
        );
      });
      const result = await fetchWeekBundle(start, today);
      networkDone = true;
      const readAt = Date.now();
      if (result.status === "ready" && startedGeneration === generation.current) {
        cacheRef.current.set(key, { data: result.data, fetchedAt });
      }
      if (result.status === "ready") void writeCache(`nutrition:weekBundle:${key}`, result.data, readAt);
      if (request !== latestRequest.current) return;
      const entry = result.status === "ready" ? null : await cached;
      if (request !== latestRequest.current) return;
      const offline = !isOnline();
      setState((current) => {
        if (result.status === "ready") return { dataKey: key, data: result.data, loading: false, error: "", syncedAt: readAt, stale: false };
        const error = result.status === "error" ? result.error : result.reason;
        // Okunamadı: hafta önbellekte varsa o gösterilir (bayat; çevrimdışıyken hata notu yok).
        if (current.dataKey !== key && entry) {
          return { dataKey: key, data: entry.data, loading: false, error: offline ? "" : error, syncedAt: entry.savedAt, stale: true };
        }
        // Eldeki veri gösterilmeye devam eder; başka haftanınsa ekran hatayı "Tekrar dene" ile gösterir.
        const showing = current.dataKey === key && current.data !== null;
        return { ...current, loading: false, error: offline && showing ? "" : error, stale: showing };
      });
      if (result.status === "ready") prefetchNeighbors(start, today);
    },
    [prefetchNeighbors],
  );

  useEffect(() => {
    targetRef.current = { weekStart, todayKey };
    if (!enabled) return;
    const key = bundleKey(weekStart, todayKey);
    const cached = cacheRef.current.get(key);
    setState((current) =>
      cached
        ? { ...current, dataKey: key, data: cached.data, loading: false, error: "" }
        : { ...current, loading: true, error: "" },
    );
    void load(weekStart, todayKey);
  }, [enabled, weekStart, todayKey, load]);

  // Sekmeye dönünce görünen hafta tazelenir.
  useEffect(() => {
    if (!enabled) return;
    const handleVisibility = () => {
      if (document.visibilityState === "visible") void load(targetRef.current.weekStart, targetRef.current.todayKey);
    };
    document.addEventListener("visibilitychange", handleVisibility);
    // Bağlantı geri gelince de tazelenir (çevrimdışıyken gösterilen bayat hafta).
    const offReconnect = onReconnect(() => void load(targetRef.current.weekStart, targetRef.current.todayKey));
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      offReconnect();
    };
  }, [enabled, load]);

  const reload = useCallback(() => {
    generation.current += 1;
    cacheRef.current.clear();
    return load(targetRef.current.weekStart, targetRef.current.todayKey);
  }, [load]);

  const current = state.dataKey === bundleKey(weekStart, todayKey);
  const data = enabled && current ? state.data : null;
  useReportDataAge(enabled && current ? state.syncedAt : null, enabled && current && state.stale);

  return {
    /** Seçili haftanın verisi; okunurken ya da okunamadıysa null. */
    data,
    /** Seçili hafta okunurken son okunan (başka) haftanın verisi; ekran soluk ve etkisiz gösterir. */
    previous: !current ? state.data : null,
    loading: enabled && (state.loading || (data === null && !state.error)),
    error: state.error,
    reload,
  };
}
