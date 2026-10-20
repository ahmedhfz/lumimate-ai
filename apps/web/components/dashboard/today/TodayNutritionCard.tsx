"use client";

import Link from "next/link";
import { ChevronRight, UtensilsCrossed } from "lucide-react";
import { getProgressPercent, getRemainingKcal } from "@/lib/features/nutrition/calculations";
import { formatNumber } from "@/lib/features/nutrition/labels";
import { saveConfirmedMeal } from "@/lib/features/nutrition/services/client";
import { useNutritionDay } from "@/lib/features/nutrition/use-nutrition-day";
import { Card } from "@/components/ui/Card";
import { Progress } from "@/components/ui/Progress";
import { MealLogComposer } from "@/components/nutrition/MealLogComposer";

const NUTRITION_HREF = "/dashboard/nutrition";

// Bugün ekranındaki kompakt "Ne yedin?" kartı: kalan kalori ve Beslenme sayfasıyla aynı onay akışı.
export function TodayNutritionCard() {
  const { day, loading, error, runMutation } = useNutritionDay();
  const profile = day?.profile ?? null;

  return (
    <Card className="p-4" padding="none" data-testid="today-nutrition-card">
      {/* Link 44px dokunma kutusunu korur ama -my-2 ile başlık satırını 28px'e indirir (xl'de sohbet alanından
          daha az yer alır); taşan 8px + alttaki mt-4, sonraki satırdaki hedeflerle ≥8px aralık bırakır. */}
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
          <UtensilsCrossed size={20} className="text-primary" aria-hidden="true" /> Ne yedin?
        </h2>
        <Link
          href={NUTRITION_HREF}
          className="-my-2 inline-flex min-h-11 items-center gap-1 rounded-button px-2 text-sm font-semibold text-primary transition hover:bg-lilac"
        >
          Beslenme <ChevronRight size={16} aria-hidden="true" />
        </Link>
      </div>

      {loading && !day ? (
        // İskelet profilsiz düzenden (metin + buton satırı) yüksek değildir; veri gelince Today akışı yukarı zıplamaz.
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between" role="status">
          <span className="sr-only">Yükleniyor...</span>
          {/* Metin satırı yer tutucusu: yüksekliği text-sm satır yüksekliğidir (yoğunluk kuralı dahil). */}
          <span aria-hidden="true" className="w-full max-w-[280px] rounded-full bg-lilac text-sm motion-safe:animate-pulse">&nbsp;</span>
          <span aria-hidden="true" className="h-[44px] shrink-0 rounded-button bg-lilac motion-safe:animate-pulse sm:w-[132px]" />
        </div>
      ) : null}
      {error && !day ? <p className="mt-4 text-sm font-semibold text-rose" role="alert">{error}</p> : null}

      {day && !profile ? (
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted">Kalori takibine başlamak için önce beslenme profilini oluştur.</p>
          <Link
            href={NUTRITION_HREF}
            className="inline-flex h-11 shrink-0 items-center justify-center rounded-button bg-primary-soft px-4 text-sm font-semibold text-white shadow-button"
          >
            Profili oluştur
          </Link>
        </div>
      ) : null}

      {day && profile ? (
        <div className="mt-4 grid gap-3 lg:grid-cols-[minmax(0,260px)_minmax(0,1fr)] lg:items-start">
          <div>
            <TodayRemaining consumed={day.totals.kcal} target={profile.kcal_target} />
          </div>
          <MealLogComposer
            onConfirm={(items, rawText) =>
              runMutation((supabase, today) => saveConfirmedMeal(supabase, { eatenOn: today, rawInput: rawText, items }))
            }
          />
        </div>
      ) : null}
    </Card>
  );
}

function TodayRemaining({ consumed, target }: { consumed: number; target: number }) {
  const remaining = getRemainingKcal(target, consumed);

  return (
    <>
      <p className="text-sm text-muted">
        <span className={remaining.over ? "text-xl font-semibold text-rose" : "text-xl font-semibold text-ink"}>
          {formatNumber(remaining.amount)} kcal
        </span>{" "}
        {remaining.over ? "fazla" : "kaldı"} · {formatNumber(consumed)} / {formatNumber(target)}
      </p>
      <Progress value={getProgressPercent(consumed, target)} className="mt-2 h-2.5" />
    </>
  );
}
