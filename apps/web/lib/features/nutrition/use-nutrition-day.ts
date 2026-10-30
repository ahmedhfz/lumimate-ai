"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { MutationResult, NutritionDaySummary, NutritionWeekDay, TaskDateKey } from "@lumimate/shared";
import { getTodayDateKey } from "@/lib/features/date/today-key";
import { fetchNutritionDay, fetchNutritionWeek } from "@/lib/features/nutrition/services/client";
import { clampNutritionDay } from "@/lib/features/nutrition/view-model";
import { createClient } from "@/lib/supabase/client";

const DAY_CHECK_INTERVAL_MS = 60_000;

/** Gün okunduğu halde 7 günlük özet okunamadığında `error` bu metindir (ekran haftalık kartta ayrıca gösterir). */
export const NUTRITION_WEEK_ERROR = "Haftalık özet alınamadı.";

type NutritionDayState = {
  /** Son gün okumasındaki İstanbul günü. */
  todayKey: TaskDateKey;
  /** Seçili geçmiş gün; null = bugün (sekme gece açık kalırsa yeni güne geçer). */
  selectedKey: TaskDateKey | null;
  /** `day` verisinin günü. */
  dayKey: TaskDateKey | null;
  day: NutritionDaySummary | null;
  /** 7 günlük özet her zaman bugüne göredir (seçili günden bağımsız). */
  week: NutritionWeekDay[] | null;
  weekKey: TaskDateKey | null;
  loading: boolean;
  dayError: string;
  weekError: boolean;
};

type NutritionMutation<T> = (supabase: ReturnType<typeof createClient>, dayKey: TaskDateKey) => Promise<MutationResult<T>>;

/**
 * Seçili günün (varsayılan bugün, İstanbul günü) beslenme özeti ve isteğe bağlı 7 günlük özet (bugüne göre).
 * Bugün seçiliyken gün her okumada ve her yazmada yeniden hesaplanır; sekme gece açık kalsa da kayıt doğru güne yazılır.
 * Geçmiş gün `selectDay` ile seçilir (en çok 30 gün geri); `runMutation` yazmayı seçili günle çalıştırır ve başarılıysa
 * seçili günü ve haftayı yeniden okur. Gün ve hafta okumaları ayrı sayaçla eşlenir: geç dönen eski cevap (ör. önceki
 * seçili günün) yeni veriyi ezmez; `day` yalnız görünen günün verisiyse döner, değilse gün okunurken null'dır.
 */
export function useNutritionDay({ includeWeek = false }: { includeWeek?: boolean } = {}) {
  const latestDayRequest = useRef(0);
  const latestWeekRequest = useRef(0);
  const loadedTodayKey = useRef<TaskDateKey | null>(null);
  const selectedRef = useRef<TaskDateKey | null>(null);
  const [state, setState] = useState<NutritionDayState>(() => ({
    todayKey: getTodayDateKey(),
    selectedKey: null,
    dayKey: null,
    day: null,
    week: null,
    weekKey: null,
    loading: true,
    dayError: "",
    weekError: false,
  }));

  const reload = useCallback(
    async ({ week = true }: { week?: boolean } = {}) => {
      const todayKey = getTodayDateKey();
      const dayKey = selectedRef.current ?? todayKey;
      const withWeek = includeWeek && week;
      const dayRequest = ++latestDayRequest.current;
      const weekRequest = withWeek ? ++latestWeekRequest.current : 0;
      const supabase = createClient();
      const [dayResult, weekResult] = await Promise.all([
        fetchNutritionDay(supabase, dayKey),
        withWeek ? fetchNutritionWeek(supabase, todayKey) : Promise.resolve(null),
      ]);

      // Geç dönen eski istek yeni veriyi ezmez (gün ve hafta ayrı ayrı).
      const dayCurrent = dayRequest === latestDayRequest.current;
      const weekCurrent = weekResult !== null && weekRequest === latestWeekRequest.current;
      if (!dayCurrent && !weekCurrent) return;
      if (dayCurrent && dayResult.status === "ready") loadedTodayKey.current = todayKey;

      setState((current) => {
        const next = { ...current };
        if (weekCurrent && weekResult) {
          if (weekResult.status === "ready") {
            next.week = weekResult.data;
            next.weekKey = todayKey;
            next.weekError = false;
          } else {
            // Okunamadıysa aynı günün eski özeti kalır; gün değiştiyse önceki günün haftası gösterilmez.
            if (current.weekKey !== todayKey) next.week = null;
            next.weekError = true;
          }
        }
        if (dayCurrent) {
          next.todayKey = todayKey;
          next.loading = false;
          if (dayResult.status === "ready") {
            next.dayKey = dayKey;
            next.day = dayResult.data;
            next.dayError = "";
          } else {
            // Eldeki veri aynı günündeyse gösterilmeye devam eder (ekranda kompakt not); başka günündeyse `day` null
            // kalır ve ekran hatayı "Tekrar dene" ile gösterir.
            next.dayError = dayResult.status === "error" ? dayResult.error : dayResult.reason;
          }
        }
        return next;
      });
    },
    [includeWeek],
  );

  useEffect(() => {
    void reload();

    // Sekmeye dönünce veri yenilenir; açık kalan sekmede gün değişince özet (bugün seçiliyse) yeni güne geçer.
    const handleVisibility = () => {
      if (document.visibilityState === "visible") void reload();
    };
    const interval = window.setInterval(() => {
      if (loadedTodayKey.current !== getTodayDateKey()) void reload();
    }, DAY_CHECK_INTERVAL_MS);

    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      window.clearInterval(interval);
    };
  }, [reload]);

  /** Günü seçer (bugün ya da en çok 30 gün öncesi); bugün ve ilerisi bugünü izler. Haftalık özet yeniden okunmaz. */
  const selectDay = useCallback(
    (dateKey: TaskDateKey) => {
      const todayKey = getTodayDateKey();
      const clamped = clampNutritionDay(dateKey, todayKey);
      const next = clamped === todayKey ? null : clamped;
      if (next === selectedRef.current) return;
      selectedRef.current = next;
      setState((current) => ({ ...current, selectedKey: next, loading: true, dayError: "" }));
      void reload({ week: false });
    },
    [reload],
  );

  const runMutation = useCallback(
    async <T>(mutation: NutritionMutation<T>) => {
      // Yazmanın günü çağrı anındaki seçimdir; cevap gelmeden gün değişse de kayıt seçilen güne gider.
      const result = await mutation(createClient(), selectedRef.current ?? getTodayDateKey());
      if (result.ok) await reload();
      return result;
    },
    [reload],
  );

  const viewKey = state.selectedKey ?? state.todayKey;

  return {
    todayKey: state.todayKey,
    /** Görünen gün (seçili gün ya da bugün). */
    dayKey: viewKey,
    day: state.dayKey === viewKey ? state.day : null,
    /** Son okunan profil (kullanıcıya ait, günden bağımsız): gün okunurken başlık ve "+" yerinde kalır. */
    profile: state.day?.profile ?? null,
    week: state.week,
    loading: state.loading,
    error: state.dayError || (state.weekError ? NUTRITION_WEEK_ERROR : ""),
    reload,
    runMutation,
    selectDay,
  };
}
