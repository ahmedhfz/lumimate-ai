"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { MutationResult, NutritionDaySummary, NutritionWeekDay } from "@lumimate/shared";
import { getTodayDateKey } from "@/lib/features/date/today-key";
import { fetchNutritionDay, fetchNutritionWeek } from "@/lib/features/nutrition/services/client";
import { createClient } from "@/lib/supabase/client";

type NutritionDayState = {
  day: NutritionDaySummary | null;
  week: NutritionWeekDay[] | null;
  loading: boolean;
  error: string;
};

/**
 * Bugünün (İstanbul günü) beslenme özeti ve isteğe bağlı 7 günlük özet.
 * `runMutation` bir yazma yapar ve başarılıysa veriyi yeniden okur.
 */
export function useNutritionDay({ includeWeek = false }: { includeWeek?: boolean } = {}) {
  const todayKey = getTodayDateKey();
  const latestRequest = useRef(0);
  const [state, setState] = useState<NutritionDayState>({ day: null, week: null, loading: true, error: "" });

  const reload = useCallback(async () => {
    const requestId = ++latestRequest.current;
    const supabase = createClient();
    const [dayResult, weekResult] = await Promise.all([
      fetchNutritionDay(supabase, todayKey),
      includeWeek ? fetchNutritionWeek(supabase, todayKey) : Promise.resolve(null),
    ]);

    // Geç dönen eski istek yeni veriyi ezmez.
    if (requestId !== latestRequest.current) return;

    if (dayResult.status !== "ready") {
      setState((current) => ({
        ...current,
        loading: false,
        error: dayResult.status === "error" ? dayResult.error : dayResult.reason,
      }));
      return;
    }

    setState((current) => ({
      day: dayResult.data,
      week: weekResult?.status === "ready" ? weekResult.data : current.week,
      loading: false,
      error: weekResult && weekResult.status !== "ready" ? "Haftalık özet alınamadı." : "",
    }));
  }, [includeWeek, todayKey]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const runMutation = useCallback(
    async <T>(mutation: (supabase: ReturnType<typeof createClient>) => Promise<MutationResult<T>>) => {
      const result = await mutation(createClient());
      if (result.ok) await reload();
      return result;
    },
    [reload],
  );

  return { todayKey, ...state, reload, runMutation };
}
