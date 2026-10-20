"use client";

import { useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { NUTRITION_MEALS, type TaskDateKey } from "@lumimate/shared";
import {
  addWaterLog,
  deleteMealEntry,
  deleteWaterLog,
  saveConfirmedMeal,
  saveNutritionProfile,
  updateMealEntry,
  upsertWeightLog,
} from "@/lib/features/nutrition/services/client";
import { useNutritionDay } from "@/lib/features/nutrition/use-nutrition-day";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { MealLogComposer } from "@/components/nutrition/MealLogComposer";
import { MealSectionCard } from "@/components/nutrition/MealSectionCard";
import { NutritionProfileForm } from "@/components/nutrition/NutritionProfileForm";
import { NutritionSummaryCard } from "@/components/nutrition/NutritionSummaryCard";
import { WaterCard } from "@/components/nutrition/WaterCard";
import { WeeklyKcalChart } from "@/components/nutrition/WeeklyKcalChart";
import { WeightCard } from "@/components/nutrition/WeightCard";

export default function NutritionPage() {
  const { todayKey, day, week, loading, error, runMutation } = useNutritionDay({ includeWeek: true });
  const [editingProfile, setEditingProfile] = useState(false);
  const profile = day?.profile ?? null;
  const showProfileForm = Boolean(day) && (!profile || editingProfile);

  return (
    <main className="space-y-5">
      <div className="flex flex-col items-start gap-3">
        <div>
          <h1 className="text-[34px] font-semibold leading-tight text-ink">Beslenme</h1>
          <p className="mt-1.5 text-base text-muted">Ne yediğini yaz, AI ayrıştırsın, sen onayla.</p>
        </div>
        {profile && !editingProfile ? (
          <Button variant="secondary" onClick={() => setEditingProfile(true)}>
            <SlidersHorizontal size={18} aria-hidden="true" /> Profil ve hedefler
          </Button>
        ) : null}
      </div>

      {error ? (
        <Card className="border-rose/20 p-4 text-sm font-semibold text-rose" padding="none" role="alert">
          {error}
        </Card>
      ) : null}

      {loading && !day ? (
        <Card className="p-5 text-sm font-semibold text-muted" padding="none" role="status">
          Beslenme verileri yükleniyor...
        </Card>
      ) : null}

      {day && showProfileForm ? (
        <NutritionProfileForm
          profile={profile}
          latestWeightKg={day.latest_weight?.weight_kg ?? null}
          todayKey={todayKey}
          onCancel={profile ? () => setEditingProfile(false) : undefined}
          onSubmit={async (values, weightKg) => {
            const result = await runMutation((supabase, today) =>
              saveNutritionProfile(supabase, values, weightKg === null ? null : { day: today, weightKg }),
            );
            if (result.ok) setEditingProfile(false);
            return result;
          }}
        />
      ) : null}

      {day && profile && !editingProfile ? (
        <>
          <NutritionSummaryCard totals={day.totals} profile={profile} />

          {/* grid-cols-1 = minmax(0,1fr): uzun besin adı tek kolonu viewport'tan geniş açamaz. */}
          <section className="grid grid-cols-1 gap-4 md:grid-cols-2" aria-label="Öğünler">
            {NUTRITION_MEALS.map((meal) => (
              <MealSectionCard
                key={meal}
                meal={meal}
                entries={day.entries.filter((entry) => entry.meal === meal)}
                totalKcal={day.meals.find((total) => total.meal === meal)?.kcal ?? 0}
                onUpdate={(entry, values) =>
                  runMutation((supabase) => updateMealEntry(supabase, entry.id, entry.eaten_on as TaskDateKey, values))
                }
                onDelete={(entry) => runMutation((supabase) => deleteMealEntry(supabase, entry.id))}
              />
            ))}
          </section>

          {/* Mobilde floating menünün üstünde, masaüstünde sayfanın altında sabit kalır; kısa yatayda akışta durur. */}
          <div className="sticky bottom-[96px] z-20 lg:bottom-4 [@media(max-height:500px)]:static">
            <Card className="p-3 shadow-card" padding="none">
              <MealLogComposer
                onConfirm={(items, rawText) =>
                  runMutation((supabase, today) => saveConfirmedMeal(supabase, { eatenOn: today, rawInput: rawText, items }))
                }
              />
            </Card>
          </div>

          <section className="grid grid-cols-1 gap-4 md:grid-cols-2" aria-label="Su ve kilo">
            <WaterCard
              waterMl={day.water_ml}
              targetMl={profile.water_ml_target}
              logs={day.water_logs}
              onAdd={(amountMl) => runMutation((supabase, today) => addWaterLog(supabase, today, amountMl))}
              onUndo={(logId) => runMutation((supabase) => deleteWaterLog(supabase, logId))}
            />
            {/* Sunucudaki kilo veya gün değişince taslak sıfırlanır; eski değer kaydı ezmez. */}
            <WeightCard
              key={`${todayKey}:${day.weight_kg ?? ""}`}
              weightKg={day.weight_kg}
              latestWeight={day.latest_weight}
              onSave={(weightKg) => runMutation((supabase, today) => upsertWeightLog(supabase, today, weightKg))}
            />
          </section>

          <WeeklyKcalChart week={week} kcalTarget={profile.kcal_target} />
        </>
      ) : null}
    </main>
  );
}
