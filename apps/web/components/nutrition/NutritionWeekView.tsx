"use client";

import type { NutritionGoal, TaskDateKey } from "@lumimate/shared";
import { ErrorNotice, useRetry } from "@/components/ui/glass";
import type { useNutritionWeek } from "@/lib/features/nutrition/use-nutrition-week";
import { buildWeekKcal, buildWeekWeight, nutritionWeekNav } from "@/lib/features/nutrition/weekly";
import { cn } from "@/lib/utils";
import styles from "./nutrition.module.css";
import { WeekKcalCard } from "./WeekKcalCard";
import { WeekWeightCard } from "./WeekWeightCard";

type NutritionWeekViewProps = {
  week: ReturnType<typeof useNutritionWeek>;
  todayKey: TaskDateKey;
  kcalTarget: number;
  goal: NutritionGoal | string;
  onOpenDay: (dayKey: TaskDateKey) => void;
  onAddMeal: () => void;
  /** Kilo ekleme paneli aralıktaki en son kiloyla açılır (yoksa null). */
  onAddWeight: (startKg: number | null) => void;
};

export function WeekLoadingState() {
  return (
    <div role="status" aria-label="Haftalık özet yükleniyor" className={cn(styles.weekGrid, "mt-d-18 lg:mt-0")}>
      <span aria-hidden="true" className="glass-card block h-[420px] animate-pulse rounded-[30px] md:h-[460px]" />
      <span aria-hidden="true" className="glass-card block h-[300px] animate-pulse rounded-[30px] md:h-[460px]" />
    </div>
  );
}

// Hafta görünümü: kalori ve kilo kartları. Hesaplar weekly.ts'te (saf); veri useNutritionWeek'ten. Hafta değişince yeni
// hafta okunurken önceki haftanın kartları soluk ve etkisiz (inert) kalır (gün görünümüyle aynı), boş iskelete düşmez.
// Hiç veri yokken iskelet ya da "Tekrar dene"li hata; eldeki haftanın tazelenmesi başarısızsa kartların üstünde kompakt not.
export function NutritionWeekView({ week, todayKey, kcalTarget, goal, onOpenDay, onAddMeal, onAddWeight }: NutritionWeekViewProps) {
  const { data, previous, loading, error, reload } = week;
  const { retrying, retry } = useRetry(reload);
  const stale = !data && loading && previous !== null;
  const shown = data ?? (stale ? previous : null);

  if (!shown) {
    return loading ? (
      <WeekLoadingState />
    ) : (
      <ErrorNotice title="Haftalık özet alınamadı." onRetry={retry} retrying={retrying} className="mt-d-18 lg:mt-0 lg:max-w-[640px]" />
    );
  }

  const isCurrentWeek = nutritionWeekNav(shown.weekStart, todayKey).isCurrent;
  const kcal = buildWeekKcal(shown.days, { weekStart: shown.weekStart, todayKey, kcalTarget, goal });
  const weight = shown.weights ? buildWeekWeight(shown.weights, { weekStart: shown.weekStart, todayKey, goal }) : null;

  return (
    <>
      {error && data ? <ErrorNotice compact title={error} onRetry={retry} retrying={retrying} radius={22} className="mt-d-14 lg:mt-0" /> : null}
      <div className={cn(styles.weekGrid, stale && styles.dayStale, "mt-d-18 lg:mt-0")} inert={stale} aria-busy={stale || undefined}>
        <WeekKcalCard summary={kcal} isCurrentWeek={isCurrentWeek} onOpenDay={onOpenDay} onAddMeal={onAddMeal} />
        <WeekWeightCard
          summary={weight}
          isCurrentWeek={isCurrentWeek}
          todayKey={todayKey}
          onAddWeight={() => onAddWeight(weight?.latestKg ?? null)}
          onRetry={retry}
          retrying={retrying}
        />
      </div>
    </>
  );
}
