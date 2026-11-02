"use client";

import { useId } from "react";
import type { NutritionDaySummary, NutritionMeal } from "@lumimate/shared";
import { SolarIcon, type SolarIconName } from "@/components/icons/solar";
import { IconButton } from "@/components/ui/glass";
import { MEAL_LABELS } from "@/lib/features/nutrition/labels";
import { MEAL_DISPLAY_ORDER, MEAL_TARGET_COPY, formatInteger, mealStartTime } from "@/lib/features/nutrition/view-model";
import { cn } from "@/lib/utils";
import { CountUpInteger } from "./CountUpInteger";
import type { MealAddMethod, MealDraftSummary } from "./MealAddSheet";
import { MEAL_ICONS } from "./meal-visuals";

type MealEntry = NutritionDaySummary["entries"][number];

type MealAddMethodsProps = {
  voiceAvailable: boolean;
  onOpen: (method: MealAddMethod) => void;
  /** Panel kapalıyken bekleyen taslak; null ya da boşsa hap gösterilmez. */
  draft?: MealDraftSummary | null;
  /** Taslak hapı: paneli taslakla açar. */
  onResumeDraft?: () => void;
};

const METHODS: { method: MealAddMethod; label: string; ariaLabel: string; icon: SolarIconName }[] = [
  { method: "camera", label: "Kamera", ariaLabel: "Kamerayla ekle: tabak, barkod ya da etiket", icon: "camera" },
  // Erişilebilir ad görünür kelimeyle başlar (sesli komutla "Söyle"ye basılabilsin).
  { method: "voice", label: "Söyle", ariaLabel: "Söyle: sesle ekle", icon: "microphone" },
  { method: "type", label: "Yaz", ariaLabel: "Yazarak ekle", icon: "pen" },
  { method: "saved", label: "Kayıtlı", ariaLabel: "Kayıtlı öğünlerden ekle", icon: "bookmark" },
];

// "Öğün ekle" yöntem kartları: her biri paneli o yöntemle açar. Kamera (tabak, barkod, etiket) en zengin yol olduğu
// için dolu birincil ikonla öne çıkar. "Söyle" yalnız tarayıcı sesle eklemeyi destekliyorsa görünür. Panel kaydedilmeden
// kapandıysa başlığın altında taslak hapı çıkar ("Taslak · 3 kalem · 674 kcal · Devam et"); dokununca panel taslakla açılır.
export function MealAddMethods({ voiceAvailable, onOpen, draft = null, onResumeDraft }: MealAddMethodsProps) {
  const headingId = useId();
  const methods = METHODS.filter((item) => item.method !== "voice" || voiceAvailable);
  const showDraft = Boolean(draft && draft.count > 0 && onResumeDraft);

  return (
    <section aria-labelledby={headingId} className="lm-rise" style={{ animationDelay: "120ms" }}>
      <h2 id={headingId} className="lm-h2 mb-d-10 px-[2px]">
        Öğün ekle
      </h2>
      {showDraft && draft ? (
        <button
          type="button"
          onClick={onResumeDraft}
          aria-label={`Taslağa devam et: ${draft.count} kalem, ${formatInteger(draft.kcal)} kcal`}
          className="glass-control lm-press lm-hv animate-lm-fade mb-d-10 flex min-h-11 w-full min-w-0 items-center gap-2 rounded-full py-[6px] pl-[14px] pr-[10px] text-left text-lm-ink"
        >
          <span aria-hidden="true" className="h-2 w-2 flex-none rounded-full bg-[var(--pri)]" />
          <span aria-hidden="true" className="min-w-0 flex-1 text-lm-footnote font-medium">
            <span className="whitespace-nowrap">Taslak</span>
            <span className="lm-mut whitespace-nowrap">{` · ${draft.count} kalem · `}</span>
            <span className="lm-mut whitespace-nowrap">{`${formatInteger(draft.kcal)} kcal`}</span>
          </span>
          <span aria-hidden="true" className="flex flex-none items-center gap-[2px] text-lm-footnote font-semibold text-lm-pri-text">
            Devam et
            <SolarIcon name="alt-arrow-right" size={16} />
          </span>
        </button>
      ) : null}
      <div className={cn("grid gap-d-10", methods.length === 4 ? "grid-cols-4" : "grid-cols-3")}>
        {methods.map((item) => {
          const primary = item.method === "camera";
          return (
            <button
              key={item.method}
              type="button"
              aria-label={item.ariaLabel}
              onClick={() => onOpen(item.method)}
              className="glass-card lm-press lm-hv flex min-h-[92px] min-w-0 flex-col items-center justify-center gap-[10px] rounded-[22px] px-1 py-d-14 text-lm-ink"
            >
              <span
                aria-hidden="true"
                className={cn(
                  "grid h-11 w-11 place-items-center rounded-full",
                  primary
                    ? "bg-[var(--pri)] text-[var(--on-pri)] shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_10px_22px_-10px_rgba(109,74,255,0.9)]"
                    : "bg-lm-pri-soft text-lm-pri-text",
                )}
              >
                {primary ? <SolarIcon name="camera" variant="bold" size={21} /> : <SolarIcon name={item.icon} size={21} />}
              </span>
              <span aria-hidden="true" className="max-w-full truncate text-lm-footnote font-medium">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

type MealRowsProps = {
  /** Satırların günü: öğün saati yalnız o gün girilen kayıtlardan okunur. */
  dayKey: string;
  entries: MealEntry[];
  meals: NutritionDaySummary["meals"];
  onOpenMeal: (meal: NutritionMeal) => void;
  onAddToMeal: (meal: NutritionMeal) => void;
};

// Öğün adının solundaki dekoratif ikon; adla aynı satırda ortalanır.
function MealIcon({ meal }: { meal: NutritionMeal }) {
  return <SolarIcon name={MEAL_ICONS[meal]} size={20} className="flex-none text-lm-pri-text" />;
}

// Dört öğün satırı: dolu satır öğün detayını açar; boş satırda yalnız ikon, öğün adı ve "+" (o öğüne ekleme paneli).
export function MealRows({ dayKey, entries, meals, onOpenMeal, onAddToMeal }: MealRowsProps) {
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
              className="glass-card lm-rise flex items-center gap-3 rounded-[22px] py-d-14 pl-d-18 pr-d-14 md:min-h-[72px] md:py-d-12"
              style={delay}
            >
              <p className="flex min-w-0 flex-1 items-center gap-[10px] text-lm-body font-semibold">
                <MealIcon meal={meal} />
                {label}
              </p>
              <IconButton variant="tint" label={MEAL_TARGET_COPY[meal].add} onClick={() => onAddToMeal(meal)} className="text-lm-pri-text">
                <SolarIcon name="add" size={18} />
              </IconButton>
            </div>
          );
        }

        const kcal = meals.find((total) => total.meal === meal)?.kcal ?? list.reduce((sum, entry) => sum + entry.kcal, 0);
        const time = mealStartTime(list, dayKey);

        return (
          <button
            key={meal}
            type="button"
            onClick={() => onOpenMeal(meal)}
            aria-label={`${label}${time ? `, ${time}` : ""}, ${list.length} kalem, ${formatInteger(kcal)} kcal. Ayrıntıları aç`}
            className="glass-card lm-press lm-hv lm-rise flex w-full items-center gap-3 rounded-[22px] py-d-14 pl-d-18 pr-d-12 text-left text-lm-ink max-[359px]:gap-[10px] md:min-h-[72px] md:py-d-12 md:pr-d-14"
            style={delay}
          >
            <span className="block min-w-0 flex-1">
              <span className="flex items-center gap-[10px] text-lm-body font-semibold">
                <MealIcon meal={meal} />
                <span className="min-w-0">
                  {label}
                  {time ? <span className="lm-mut whitespace-nowrap text-lm-footnote font-medium">{` · ${time}`}</span> : null}
                </span>
              </span>
              <span className="lm-mut mt-[2px] line-clamp-2 pl-[30px] text-lm-footnote [overflow-wrap:anywhere]">
                {list.map((entry) => entry.name).join(", ")}
              </span>
            </span>
            <span className="flex-none whitespace-nowrap text-lm-body font-semibold">
              <CountUpInteger value={kcal} /> kcal
            </span>
            {/* 360 px altında ok gizlenir (dekoratif): öğün adı ve saati tek satıra sığsın. */}
            <SolarIcon name="alt-arrow-right" size={16} className="flex-none opacity-60 max-[359px]:hidden" />
          </button>
        );
      })}
    </section>
  );
}
