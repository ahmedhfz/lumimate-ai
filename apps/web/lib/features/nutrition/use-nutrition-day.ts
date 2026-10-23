"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { MutationResult, NutritionDaySummary, NutritionWeekDay, TaskDateKey } from "@lumimate/shared";
import { getTodayDateKey } from "@/lib/features/date/today-key";
import { fetchNutritionDay, fetchNutritionWeek } from "@/lib/features/nutrition/services/client";
import { createClient } from "@/lib/supabase/client";

const DAY_CHECK_INTERVAL_MS = 60_000;

/** Gün okunduğu halde 7 günlük özet okunamadığında `error` bu metindir (ekran haftalık kartta ayrıca gösterir). */
export const NUTRITION_WEEK_ERROR = "Haftalık özet alınamadı.";

type NutritionDayState = {
  todayKey: TaskDateKey;
  day: NutritionDaySummary | null;
  week: NutritionWeekDay[] | null;
  loading: boolean;
  error: string;
};

type NutritionMutation<T> = (supabase: ReturnType<typeof createClient>, todayKey: TaskDateKey) => Promise<MutationResult<T>>;

/**
 * Bugünün (İstanbul günü) beslenme özeti ve isteğe bağlı 7 günlük özet.
 * Gün her okumada ve her yazmada yeniden hesaplanır; sekme gece açık kalsa da kayıt doğru güne yazılır.
 * `runMutation` yazmayı o anki günle çalıştırır ve başarılıysa veriyi yeniden okur.
 */
export function useNutritionDay({ includeWeek = false }: { includeWeek?: boolean } = {}) {
  const latestRequest = useRef(0);
  const loadedDayKey = useRef<TaskDateKey | null>(null);
  const [state, setState] = useState<NutritionDayState>(() => ({
    todayKey: getTodayDateKey(),
    day: null,
    week: null,
    loading: true,
    error: "",
  }));

  const reload = useCallback(async () => {
    const requestId = ++latestRequest.current;
    const todayKey = getTodayDateKey();
    const supabase = createClient();
    const [dayResult, weekResult] = await Promise.all([
      fetchNutritionDay(supabase, todayKey),
      includeWeek ? fetchNutritionWeek(supabase, todayKey) : Promise.resolve(null),
    ]);

    // Geç dönen eski istek yeni veriyi ezmez.
    if (requestId !== latestRequest.current) return;

    if (dayResult.status !== "ready") {
      // Gün değiştiyse önceki günün verisi "bugün" diye gösterilmez; zamanlayıcı yeniden dener.
      setState((current) => ({
        ...current,
        ...(current.todayKey !== todayKey ? { day: null, week: null } : {}),
        todayKey,
        loading: false,
        error: dayResult.status === "error" ? dayResult.error : dayResult.reason,
      }));
      return;
    }

    loadedDayKey.current = todayKey;
    setState((current) => ({
      todayKey,
      day: dayResult.data,
      week: weekResult?.status === "ready" ? weekResult.data : current.todayKey === todayKey ? current.week : null,
      loading: false,
      error: weekResult && weekResult.status !== "ready" ? NUTRITION_WEEK_ERROR : "",
    }));
  }, [includeWeek]);

  useEffect(() => {
    void reload();

    // Sekmeye dönünce veri yenilenir; açık kalan sekmede gün değişince özet yeni güne geçer.
    const handleVisibility = () => {
      if (document.visibilityState === "visible") void reload();
    };
    const interval = window.setInterval(() => {
      if (loadedDayKey.current !== getTodayDateKey()) void reload();
    }, DAY_CHECK_INTERVAL_MS);

    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      window.clearInterval(interval);
    };
  }, [reload]);

  const runMutation = useCallback(
    async <T>(mutation: NutritionMutation<T>) => {
      const result = await mutation(createClient(), getTodayDateKey());
      if (result.ok) await reload();
      return result;
    },
    [reload],
  );

  return { ...state, reload, runMutation };
}
