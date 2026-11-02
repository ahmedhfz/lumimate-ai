"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { MutationResult, NutritionDaySummary, NutritionWeekDay, TaskDateKey } from "@lumimate/shared";
import { getTodayDateKey } from "@/lib/features/date/today-key";
import { fetchNutritionDay, fetchNutritionWeek } from "@/lib/features/nutrition/services/client";
import { clampNutritionDay, nutritionDayNav, shiftNutritionDay } from "@/lib/features/nutrition/view-model";
import { createClient } from "@/lib/supabase/client";

const DAY_CHECK_INTERVAL_MS = 60_000;
/** Önceden okunan komşu gün bu süreden yeniyse yeniden okunmaz (gün seçilince yine arka planda tazelenir). */
const PREFETCH_FRESH_MS = 30_000;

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
  /** `day` okumasının başladığı an (performance.now()); bundan önce biten yazmalar veride vardır. */
  dayFetchedAt: number;
  /** 7 günlük özet her zaman bugüne göredir (seçili günden bağımsız). */
  week: NutritionWeekDay[] | null;
  weekKey: TaskDateKey | null;
  loading: boolean;
  dayError: string;
  weekError: boolean;
};

type CachedDay = { day: NutritionDaySummary; fetchedAt: number };

type NutritionMutation<T> = (supabase: ReturnType<typeof createClient>, dayKey: TaskDateKey) => Promise<MutationResult<T>>;

type MutationOptions = {
  /** false: başarıda veri yeniden okunmaz (art arda yazan çağıran sonunda `reload` çağırır). Varsayılan true. */
  reload?: boolean;
};

/**
 * Seçili günün (varsayılan bugün, İstanbul günü) beslenme özeti ve isteğe bağlı 7 günlük özet (bugüne göre).
 * Bugün seçiliyken gün her okumada ve her yazmada yeniden hesaplanır; sekme gece açık kalsa da kayıt doğru güne yazılır.
 * Geçmiş gün `selectDay` ile seçilir (en çok 30 gün geri); `runMutation` yazmayı seçili günle çalıştırır ve başarılıysa
 * seçili günü ve haftayı yeniden okur. Gün ve hafta okumaları ayrı sayaçla eşlenir: geç dönen eski cevap (ör. önceki
 * seçili günün) yeni veriyi ezmez; `day` yalnız görünen günün verisiyse döner, değilse gün okunurken null'dır ve son
 * okunan gün `previous` ile verilir (ekran onu soluk gösterir).
 * `prefetch` açıksa görünen gün okununca komşu günler (önceki gün; ileri tarih değilse sonraki) önceden okunur ve
 * seçilince beklemeden gösterilir (arka planda tazelenir). Her başarılı yazma önbelleği boşaltır.
 */
export function useNutritionDay({ includeWeek = false, prefetch = false }: { includeWeek?: boolean; prefetch?: boolean } = {}) {
  const latestDayRequest = useRef(0);
  const latestWeekRequest = useRef(0);
  const loadedTodayKey = useRef<TaskDateKey | null>(null);
  const selectedRef = useRef<TaskDateKey | null>(null);
  const cacheRef = useRef(new Map<TaskDateKey, CachedDay>());
  // Her başarılı yazmada artar: yazmadan önce başlamış önceden okuma önbelleğe eski veri koymaz.
  const cacheGeneration = useRef(0);
  const prefetching = useRef(new Set<TaskDateKey>());
  const [state, setState] = useState<NutritionDayState>(() => ({
    todayKey: getTodayDateKey(),
    selectedKey: null,
    dayKey: null,
    day: null,
    dayFetchedAt: 0,
    week: null,
    weekKey: null,
    loading: true,
    dayError: "",
    weekError: false,
  }));

  const prefetchNeighbors = useCallback((dayKey: TaskDateKey, todayKey: TaskDateKey) => {
    const { canGoBack, canGoForward } = nutritionDayNav(dayKey, todayKey);
    const neighbors = [
      canGoBack ? shiftNutritionDay(dayKey, -1, todayKey) : null,
      canGoForward ? shiftNutritionDay(dayKey, 1, todayKey) : null,
    ].filter((key): key is TaskDateKey => key !== null && key !== dayKey);
    const now = performance.now();
    for (const key of neighbors) {
      const cached = cacheRef.current.get(key);
      if ((cached && now - cached.fetchedAt < PREFETCH_FRESH_MS) || prefetching.current.has(key)) continue;
      prefetching.current.add(key);
      const generation = cacheGeneration.current;
      const fetchedAt = performance.now();
      void fetchNutritionDay(createClient(), key)
        .then((result) => {
          if (result.status === "ready" && generation === cacheGeneration.current) {
            cacheRef.current.set(key, { day: result.data, fetchedAt });
          }
        })
        .catch(() => {
          // Önceden okuma isteğe bağlıdır; gün seçilince normal okuma yapılır.
        })
        .finally(() => prefetching.current.delete(key));
    }
  }, []);

  const reload = useCallback(
    async ({ week = true }: { week?: boolean } = {}) => {
      const todayKey = getTodayDateKey();
      const dayKey = selectedRef.current ?? todayKey;
      const withWeek = includeWeek && week;
      const dayRequest = ++latestDayRequest.current;
      const weekRequest = withWeek ? ++latestWeekRequest.current : 0;
      const generation = cacheGeneration.current;
      const fetchedAt = performance.now();
      const supabase = createClient();
      const [dayResult, weekResult] = await Promise.all([
        fetchNutritionDay(supabase, dayKey),
        withWeek ? fetchNutritionWeek(supabase, todayKey) : Promise.resolve(null),
      ]);

      if (dayResult.status === "ready" && generation === cacheGeneration.current) {
        cacheRef.current.set(dayKey, { day: dayResult.data, fetchedAt });
      }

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
            next.dayFetchedAt = fetchedAt;
            next.dayError = "";
          } else {
            // Eldeki veri aynı günündeyse gösterilmeye devam eder (ekranda kompakt not); başka günündeyse `day` null
            // kalır ve ekran hatayı "Tekrar dene" ile gösterir.
            next.dayError = dayResult.status === "error" ? dayResult.error : dayResult.reason;
          }
        }
        return next;
      });

      if (prefetch && dayCurrent && dayResult.status === "ready") prefetchNeighbors(dayKey, todayKey);
    },
    [includeWeek, prefetch, prefetchNeighbors],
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

  /**
   * Günü seçer (bugün ya da en çok 30 gün öncesi); bugün ve ilerisi bugünü izler. Haftalık özet yeniden okunmaz. Gün
   * önceden okunduysa hemen gösterilir ve arka planda tazelenir; okunmadıysa okunurken önceki gün `previous`'ta kalır.
   */
  const selectDay = useCallback(
    (dateKey: TaskDateKey) => {
      const todayKey = getTodayDateKey();
      const clamped = clampNutritionDay(dateKey, todayKey);
      const next = clamped === todayKey ? null : clamped;
      if (next === selectedRef.current) return;
      selectedRef.current = next;
      const cached = cacheRef.current.get(clamped);
      setState((current) =>
        cached
          ? {
              ...current,
              selectedKey: next,
              dayKey: clamped,
              day: cached.day,
              dayFetchedAt: cached.fetchedAt,
              loading: false,
              dayError: "",
            }
          : { ...current, selectedKey: next, loading: true, dayError: "" },
      );
      void reload({ week: false });
    },
    [reload],
  );

  const runMutation = useCallback(
    async <T>(mutation: NutritionMutation<T>, { reload: reloadAfter = true }: MutationOptions = {}) => {
      // Yazmanın günü çağrı anındaki seçimdir; cevap gelmeden gün değişse de kayıt seçilen güne gider.
      const result = await mutation(createClient(), selectedRef.current ?? getTodayDateKey());
      if (result.ok) {
        // Yazma herhangi bir günü (ör. "Bugüne tekrar ekle" geçmiş gün açıkken) değiştirebilir: önbellek boşaltılır.
        cacheGeneration.current += 1;
        cacheRef.current.clear();
        if (reloadAfter) await reload();
      }
      return result;
    },
    [reload],
  );

  const viewKey = state.selectedKey ?? state.todayKey;
  const current = state.dayKey === viewKey;

  return {
    todayKey: state.todayKey,
    /** Görünen gün (seçili gün ya da bugün). */
    dayKey: viewKey,
    day: current ? state.day : null,
    /** `day` okumasının başladığı an (performance.now()); iyimser güncellemeler bununla eşlenir. */
    dayFetchedAt: state.dayFetchedAt,
    /** Gün değişip yeni gün okunurken son okunan günün verisi ve günü (ekran soluk gösterir); yoksa null. */
    previous: !current && state.day && state.dayKey ? { day: state.day, dayKey: state.dayKey } : null,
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
