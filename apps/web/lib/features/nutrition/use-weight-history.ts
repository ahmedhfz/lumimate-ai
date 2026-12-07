"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { TaskDateKey } from "@lumimate/shared";
import { fetchAllWeightLogs } from "@/lib/features/nutrition/services/client";
import { normalizeWeightLogs, type WeightLog } from "@/lib/features/nutrition/weight-history";
import { isOnline } from "@/lib/offline/connectivity";
import { readCache, writeCache } from "@/lib/offline/read-cache";
import { createClient } from "@/lib/supabase/client";

const CACHE_KEY = "nutrition:weightHistory";

type HistoryState = {
  /** Kullanıcının bütün kilo kayıtları (eskiden yeniye); henüz okunmadıysa null. */
  logs: WeightLog[] | null;
  loading: boolean;
  error: string;
};

/**
 * Kilo geçmişi panelinin verisi: kullanıcının bütün kilo kayıtları (`weight_logs`, RLS yalnız kendi satırlarını döner;
 * `fetchAllWeightLogs` satır sınırına takılmadan sayfa sayfa okur). Panel açılınca okunur, her açılışta tazelenir;
 * okunurken eldeki kayıtlar görünür kalır. İlk açılışta cihazdaki son hâl (lib/offline/read-cache.ts) ağdan önce gelir;
 * okuma düşerse o gösterilir. `reload` panelden yapılan düzeltme ve silmeden sonra çağrılır.
 */
export function useWeightHistory({ open, todayKey }: { open: boolean; todayKey: TaskDateKey }) {
  const latestRequest = useRef(0);
  const [state, setState] = useState<HistoryState>({ logs: null, loading: false, error: "" });

  const load = useCallback(async (today: TaskDateKey) => {
    const request = ++latestRequest.current;
    setState((current) => ({ ...current, loading: true, error: "" }));
    let networkDone = false;
    const cached = readCache<WeightLog[]>(CACHE_KEY);
    void cached.then((entry) => {
      if (!entry || networkDone || request !== latestRequest.current) return;
      setState((current) => (current.logs ? current : { ...current, logs: normalizeWeightLogs(entry.data.map(toRow), today) }));
    });
    let result: Awaited<ReturnType<typeof fetchAllWeightLogs>>;
    try {
      result = await fetchAllWeightLogs(createClient(), today);
    } catch {
      result = { status: "error", error: "Kilo kayıtları alınamadı." };
    }
    networkDone = true;
    if (request !== latestRequest.current) return;
    if (result.status === "ready") {
      const logs = normalizeWeightLogs(result.data, today);
      void writeCache(CACHE_KEY, logs);
      setState({ logs, loading: false, error: "" });
      return;
    }
    const entry = await cached;
    if (request !== latestRequest.current) return;
    const error = result.status === "error" ? result.error : result.reason;
    setState((current) => ({
      logs: current.logs ?? (entry ? normalizeWeightLogs(entry.data.map(toRow), today) : null),
      loading: false,
      // Çevrimdışıyken eldeki kayıtlar gösterilir, hata notu yazılmaz.
      error: !isOnline() && (current.logs || entry) ? "" : error,
    }));
  }, []);

  useEffect(() => {
    if (open) void load(todayKey);
  }, [open, todayKey, load]);

  const reload = useCallback(() => load(todayKey), [load, todayKey]);

  return { ...state, reload };
}

function toRow(log: WeightLog) {
  return { logged_on: log.day, weight_kg: log.kg };
}
