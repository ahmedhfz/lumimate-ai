"use client";

import type { NutritionDaySummary, NutritionMeal } from "@lumimate/shared";
import { SolarIcon, type SolarIconName } from "@/components/icons/solar";
import { IconButton } from "@/components/ui/glass";
import { MEAL_LABELS } from "@/lib/features/nutrition/labels";
import { MEAL_DISPLAY_ORDER, MEAL_TARGET_COPY, formatInteger, mealStartTime } from "@/lib/features/nutrition/view-model";
import { cn } from "@/lib/utils";
import { MEAL_TONES } from "./meal-visuals";
import styles from "./nutrition.module.css";

type MealEntry = NutritionDaySummary["entries"][number];

/** Öğün ekleme yöntemlerinin kısa listesi; "Sesle söyle" yalnız tarayıcı destekliyorsa. */
export function methodSummary(voiceAvailable: boolean) {
  return voiceAvailable ? "Yazı, ses, etiket fotoğrafı ya da kayıtlı öğün" : "Yazı, etiket fotoğrafı ya da kayıtlı öğün";
}

type MealAddButtonProps = { voiceAvailable: boolean; onOpen: () => void };

// "Öğün ekle" kartı (P2/P3): mor küre, başlık, yöntemler ve sağda yöntem ikonları.
export function MealAddButton({ voiceAvailable, onOpen }: MealAddButtonProps) {
  const icons: SolarIconName[] = voiceAvailable ? ["microphone", "camera", "bookmark"] : ["pen-new-square", "camera", "bookmark"];

  return (
    <button
      type="button"
      onClick={onOpen}
      className="glass-control lm-press lm-hv lm-rise flex w-full items-center gap-d-12 rounded-[28px] py-[10px] pl-[10px] pr-[12px] text-left text-lm-ink"
      style={{ animationDelay: "120ms" }}
    >
      <span
        aria-hidden="true"
        className="grid h-11 w-11 flex-none place-items-center rounded-full bg-[var(--pri)] text-[var(--on-pri)] shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_10px_22px_-10px_rgba(109,74,255,0.9)]"
      >
        <SolarIcon name="add-circle" variant="bold" size={22} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
        <span className="text-[16px] font-[650] leading-5">Öğün ekle</span>
        <span className="lm-mut text-[13px] font-medium leading-[18px]">{methodSummary(voiceAvailable)}</span>
      </span>
      <span aria-hidden="true" className={cn("flex flex-none gap-1 text-lm-pri-text", styles.methodIcons)}>
        {icons.map((icon) => (
          <span key={icon} className="glass-tint grid h-8 w-8 place-items-center rounded-full">
            <SolarIcon name={icon} size={17} />
          </span>
        ))}
      </span>
    </button>
  );
}

type MealRowsProps = {
  entries: MealEntry[];
  meals: NutritionDaySummary["meals"];
  onOpenMeal: (meal: NutritionMeal) => void;
  onAddToMeal: (meal: NutritionMeal) => void;
};

function MealBox({ meal }: { meal: NutritionMeal }) {
  const tone = MEAL_TONES[meal];
  return (
    <span
      aria-hidden="true"
      className="grid h-10 w-10 flex-none place-items-center rounded-[13px] text-[15px] font-bold md:h-[42px] md:w-[42px] md:rounded-[14px]"
      style={{ background: tone.background, color: tone.color }}
    >
      {tone.initial}
    </span>
  );
}

// Dört öğün satırı: dolu satır öğün detayını açar; boş satırda "+" o öğüne ekleme panelini açar.
export function MealRows({ entries, meals, onOpenMeal, onAddToMeal }: MealRowsProps) {
  return (
    <section aria-label="Öğünler" className="flex flex-col gap-d-10 md:gap-d-12">
      {MEAL_DISPLAY_ORDER.map((meal, index) => {
        const list = entries.filter((entry) => entry.meal === meal);
        const label = MEAL_LABELS[meal];
        const delay = { animationDelay: `${180 + index * 40}ms` };

        if (list.length === 0) {
          return (
            <div
              key={meal}
              className="glass-card lm-rise flex items-center gap-3 rounded-[22px] py-d-14 pl-d-16 pr-d-14 md:min-h-[72px] md:py-d-12"
              style={delay}
            >
              <MealBox meal={meal} />
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-[650] leading-5">{label}</p>
                <p className="lm-mut mt-[2px] text-[13px] font-medium leading-[18px]">Henüz eklenmedi</p>
              </div>
              <IconButton variant="tint" label={MEAL_TARGET_COPY[meal].add} onClick={() => onAddToMeal(meal)} className="text-lm-pri-text">
                <SolarIcon name="add" size={18} />
              </IconButton>
            </div>
          );
        }

        const kcal = meals.find((total) => total.meal === meal)?.kcal ?? list.reduce((sum, entry) => sum + entry.kcal, 0);
        const time = mealStartTime(list);

        return (
          <button
            key={meal}
            type="button"
            onClick={() => onOpenMeal(meal)}
            aria-label={`${label}${time ? `, ${time}` : ""}, ${list.length} kalem, ${formatInteger(kcal)} kcal. Ayrıntıları aç`}
            className="glass-card lm-press lm-hv lm-rise flex w-full items-center gap-3 rounded-[22px] py-d-14 pl-d-16 pr-d-12 text-left text-lm-ink max-[359px]:gap-[10px] md:min-h-[72px] md:py-d-12 md:pr-d-14"
            style={delay}
          >
            <MealBox meal={meal} />
            <span className="block min-w-0 flex-1">
              <span className="block text-[15px] font-[650] leading-5">
                {label}
                {time ? <span className="lm-mut whitespace-nowrap text-[13px] font-medium">{` · ${time}`}</span> : null}
              </span>
              <span className="lm-mut mt-[2px] line-clamp-2 text-[13px] font-medium leading-[18px] [overflow-wrap:anywhere]">
                {list.map((entry) => entry.name).join(", ")}
              </span>
            </span>
            <span className="flex-none whitespace-nowrap text-[14px] font-[650]">{formatInteger(kcal)} kcal</span>
            {/* 360 px altında ok gizlenir (dekoratif): öğün adı ve saati tek satıra sığsın. */}
            <SolarIcon name="alt-arrow-right" size={16} className="flex-none opacity-60 max-[359px]:hidden" />
          </button>
        );
      })}
    </section>
  );
}
