"use client";

import type { NutritionMeal } from "@lumimate/shared";
import { SolarIcon } from "@/components/icons/solar";
import { MEAL_LABELS } from "@/lib/features/nutrition/labels";
import { splitRawName } from "@/lib/features/nutrition/meal-compose";
import { MEAL_DISPLAY_ORDER } from "@/lib/features/nutrition/view-model";
import { cn } from "@/lib/utils";

// Öğün ekleme panelinin ve kamerasının ortak küçük parçaları: hata satırı, Lumi notu, öğün seçimi ve "çiğ" rozeti.

export function StepError({ children }: { children: string }) {
  return (
    <p className="lm-err" role="alert">
      {children}
    </p>
  );
}

export function LumiNote({ text }: { text: string }) {
  return (
    <p className="glass-tint mt-3 flex gap-2 rounded-[16px] p-3 text-lm-footnote">
      <SolarIcon name="info-circle" size={18} className="text-lm-pri-text" />
      <span>
        <span className="sr-only">Lumi notu: </span>
        {text}
      </span>
    </p>
  );
}

type ComposeSlotPickerProps = {
  /** Kalemlerin yazılacağı tek öğün; kalemler farklı öğünlere yazılacaksa null (hiçbiri seçili görünmez). */
  selected: NutritionMeal | null;
  /** Lumi'nin kalemler için seçtiği öğünler (öğün elle seçilmediyse): çipte küçük yıldızla işaretlenir. */
  lumi: readonly NutritionMeal[];
  onChange: (meal: NutritionMeal) => void;
  className?: string;
};

/**
 * Öğün ekleme taslağının öğün seçimi: dört eşit hap (MealSlotPicker ile aynı görünüm), 360 px altında iki kolon. Seçili
 * hap kalemlerin gerçekten yazılacağı öğündür (kaydet düğmesiyle aynı hesap, `composeSlotView`); Lumi'nin seçtiği öğün
 * yıldızla işaretlenir. Elle seçim bütün kalemleri o öğüne yazar.
 */
export function ComposeSlotPicker({ selected, lumi, onChange, className }: ComposeSlotPickerProps) {
  return (
    <div role="group" aria-label="Öğün" className={cn("grid grid-cols-4 gap-[6px] max-[359px]:grid-cols-2 lg:gap-2", className)}>
      {MEAL_DISPLAY_ORDER.map((meal) => {
        const on = selected === meal;
        const byLumi = lumi.includes(meal);
        return (
          <button
            key={meal}
            type="button"
            aria-pressed={on}
            aria-label={byLumi ? `${MEAL_LABELS[meal]}, Lumi seçti` : undefined}
            onClick={() => onChange(meal)}
            className={cn(
              "flex h-11 min-w-0 items-center justify-center gap-1 whitespace-nowrap rounded-full border px-1 font-medium transition-[background-color,color] duration-200",
              on ? "border-transparent bg-[var(--pri)] text-[var(--on-pri)]" : "glass-tint lm-hv text-lm-ink",
            )}
          >
            <span className="text-lm-footnote lg:text-lm-body">{MEAL_LABELS[meal]}</span>
            {byLumi ? <SolarIcon name="stars" variant="duotone" size={13} className={cn("flex-none", on ? "" : "text-lm-pri-text")} /> : null}
          </button>
        );
      })}
    </div>
  );
}

/** "çiğ" rozeti: çiğ ağırlık pişmişin kalorisini taşımaz (100 g çiğ pirinç ≈ 365, pişmiş ≈ 130 kcal). */
export function RawBadge() {
  return (
    <span className="ml-[6px] inline-flex h-5 items-center rounded-full bg-lm-warn-soft px-[7px] align-[1px] text-lm-caption font-semibold text-lm-warn-text">
      çiğ
    </span>
  );
}

/** Adı "çiğ" bölümü rozet olarak yazar ("Pirinç, beyaz" + çiğ); ekran okuyucu "Pirinç, beyaz çiğ" okur. */
export function FoodName({ name }: { name: string }) {
  const { base, raw } = splitRawName(name);
  return (
    <>
      {base}
      {raw ? <RawBadge /> : null}
    </>
  );
}
