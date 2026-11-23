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
    <p className="glass-tint mt-3 flex gap-2 rounded-[14px] p-3 text-lm-footnote">
      <SolarIcon name="info-circle" size={18} className="flex-none text-lm-ink2" />
      <span>
        <span className="sr-only">Lumi notu: </span>
        {text}
      </span>
    </p>
  );
}

/**
 * Öğün seçimi şeridinin ortak görünümü (ComposeSlotPicker ve MealItemEditor'daki MealSlotPicker): iç yüzeyde dört
 * eşit seçenek; seçili olan kalkık nötr yüzeydir (mor yalnız birincil eylemde). Düğme 44 px dokunma hedefidir, kalkık
 * yüzey içine 4 px girintili çizilir. 360 px altında iki kolon.
 */
export const SLOT_GROUP_CLASS = "grid grid-cols-4 rounded-[14px] bg-[var(--tint)] max-[359px]:grid-cols-2";

export function slotButtonClass(on: boolean) {
  return cn(
    "relative flex h-11 min-w-0 items-center justify-center gap-1 whitespace-nowrap rounded-[14px] px-1 font-medium transition-colors duration-200",
    "before:absolute before:inset-[4px] before:rounded-[10px] before:transition-[background-color,box-shadow] before:duration-200 before:content-['']",
    on ? "text-lm-ink before:bg-[var(--raised)] before:shadow-[var(--raised-shadow)]" : "text-lm-ink2",
  );
}

type ComposeSlotPickerProps = {
  /** Kalemlerin yazılacağı tek öğün; kalemler farklı öğünlere yazılacaksa null (hiçbiri seçili görünmez). */
  selected: NutritionMeal | null;
  /** Lumi'nin kalemler için seçtiği öğünler (öğün elle seçilmediyse): seçenekte küçük yıldızla işaretlenir. */
  lumi: readonly NutritionMeal[];
  onChange: (meal: NutritionMeal) => void;
  className?: string;
};

/**
 * Öğün ekleme taslağının öğün seçimi: dört eşit seçenek (MealSlotPicker ile aynı görünüm), 360 px altında iki kolon.
 * Seçili olan kalemlerin gerçekten yazılacağı öğündür (kaydet düğmesiyle aynı hesap, `composeSlotView`); Lumi'nin
 * seçtiği öğün yıldızla işaretlenir. Elle seçim bütün kalemleri o öğüne yazar.
 * 360–389 px'te seçenek ~77 px: "Kahvaltı" + yıldız kalkık yüzeyin kenarına değiyordu; bu aralıkta yazı caption
 * puntosuna (12 px), yıldız 12 px'e, aralık 3 px'e iner (dört seçenek birlikte, satır tutarlı kalır).
 */
export function ComposeSlotPicker({ selected, lumi, onChange, className }: ComposeSlotPickerProps) {
  return (
    <div role="group" aria-label="Öğün" className={cn(SLOT_GROUP_CLASS, className)}>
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
            className={cn(slotButtonClass(on), "min-[360px]:max-[389px]:gap-[3px]")}
          >
            <span className="relative text-lm-footnote min-[360px]:max-[389px]:text-lm-caption lg:text-lm-body">{MEAL_LABELS[meal]}</span>
            {byLumi ? (
              <SolarIcon
                name="stars"
                variant="duotone"
                size={13}
                className="relative flex-none text-lm-pri-text min-[360px]:max-[389px]:h-3 min-[360px]:max-[389px]:w-3"
              />
            ) : null}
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
