"use client";

import { useId } from "react";
import type { NutritionDaySummary, NutritionMeal } from "@lumimate/shared";
import { SolarIcon, type SolarIconName } from "@/components/icons/solar";
import { OnlineRequiredNote } from "@/components/offline/PendingMark";
import { MEAL_LABELS } from "@/lib/features/nutrition/labels";
import { MEAL_DISPLAY_ORDER, MEAL_TARGET_COPY, formatInteger, mealEntriesInOrder, mealStartTime } from "@/lib/features/nutrition/view-model";
import { useCanWriteOnline } from "@/lib/offline/use-offline";
import { cn } from "@/lib/utils";
import { CountUpInteger } from "./CountUpInteger";
import type { MealAddMethod, MealDraftSummary } from "./MealAddSheet";
import { MEAL_ICONS } from "./meal-visuals";
import styles from "./nutrition.module.css";

type MealEntry = NutritionDaySummary["entries"][number];

type MealAddMethodsProps = {
  voiceAvailable: boolean;
  onOpen: (method: MealAddMethod) => void;
  /** Panel kapalıyken bekleyen taslak; null ya da boşsa taslak satırı gösterilmez. */
  draft?: MealDraftSummary | null;
  /** Taslak satırı: paneli taslakla açar. */
  onResumeDraft?: () => void;
};

const METHODS: { method: MealAddMethod; label: string; ariaLabel: string; icon: SolarIconName; tone: "pri" | "rose" | "help" | "warn" }[] = [
  { method: "camera", label: "Kamera", ariaLabel: "Kamerayla ekle: tabak, barkod ya da etiket", icon: "camera", tone: "pri" },
  // Erişilebilir ad görünür kelimeyle başlar (sesli komutla "Söyle"ye basılabilsin).
  { method: "voice", label: "Söyle", ariaLabel: "Söyle: sesle ekle", icon: "microphone", tone: "rose" },
  { method: "type", label: "Yaz", ariaLabel: "Yazarak ekle", icon: "pen", tone: "help" },
  { method: "saved", label: "Kayıtlı", ariaLabel: "Kayıtlı öğün, tarif ya da üründen ekle", icon: "bookmark", tone: "warn" },
];

// "Öğün ekle" yöntemleri: zeminde dört yuvarlak cam düğme (kart ya da şerit değil), altında adı; her biri paneli o
// yöntemle açar. Kamera (tabak, barkod, etiket) en zengin yol olduğu için sıvı dolu mor küredir; diğerleri kendi
// renginde yumuşak camdır (söyle gül, yaz mavi, kayıtlı kehribar). "Söyle" yalnız tarayıcı sesle eklemeyi destekliyorsa
// görünür. Panel kaydedilmeden kapandıysa başlığın altında taslak satırı çıkar ("Taslak · 3 kalem · 674 kcal · Devam
// et"); dokununca panel taslakla açılır.
export function MealAddMethods({ voiceAvailable, onOpen, draft = null, onResumeDraft }: MealAddMethodsProps) {
  const headingId = useId();
  const methods = METHODS.filter((item) => item.method !== "voice" || voiceAvailable);
  const showDraft = Boolean(draft && draft.count > 0 && onResumeDraft);
  // Öğün analizi ve kaydı internet ister: çevrimdışıyken yollar devre dışı görünür ve nedenini söyler.
  const canWrite = useCanWriteOnline();

  return (
    <section aria-labelledby={headingId} className="lm-rise" style={{ animationDelay: "120ms" }}>
      <h2 id={headingId} className="lm-h2 mb-d-10 px-[4px]">
        Öğün ekle
      </h2>
      {showDraft && draft ? (
        <button
          type="button"
          onClick={onResumeDraft}
          aria-label={`Taslağa devam et: ${draft.count} kalem, ${formatInteger(draft.kcal)} kcal`}
          className="glass-control lm-press lm-hv animate-lm-fade mb-d-10 flex min-h-11 w-full min-w-0 items-center gap-2 rounded-[14px] py-[6px] pl-[14px] pr-[10px] text-left text-lm-ink"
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
      <div className={cn(styles.methods, methods.length === 3 && styles.methodsThree)}>
        {methods.map((item) => {
          const primary = item.method === "camera";
          return (
            <button
              key={item.method}
              type="button"
              aria-label={item.ariaLabel}
              onClick={() => onOpen(item.method)}
              disabled={!canWrite}
              className={cn(styles.method, "lm-press disabled:cursor-default disabled:opacity-50")}
            >
              <span aria-hidden="true" className={cn("lm-vessel", styles.orb, primary && styles.orbFull)} data-tone={item.tone}>
                {primary ? <SolarIcon name="camera" variant="bold" size={24} /> : <SolarIcon name={item.icon} size={24} />}
              </span>
              <span aria-hidden="true" className="max-w-full truncate text-lm-footnote font-medium">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
      {!canWrite ? <OnlineRequiredNote className="mt-d-10 justify-center" text="Öğün eklemek için internet gerekli" /> : null}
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
const MEAL_ICON_TONE: Record<NutritionMeal, string> = {
  breakfast: "bg-lm-rose-soft text-lm-rose-text",
  snack: "bg-lm-ok-soft text-lm-ok-text",
  lunch: "bg-lm-warn-soft text-lm-warn-text",
  dinner: "bg-lm-pri-soft text-lm-pri-text",
};

// Günün saatine göre renklenir: sabah gül, öğle güneş sarısı, ara öğün nane, akşam mor.
function MealIcon({ meal }: { meal: NutritionMeal }) {
  return (
    <span aria-hidden="true" className={cn("grid h-[30px] w-[30px] flex-none place-items-center rounded-full", MEAL_ICON_TONE[meal])}>
      <SolarIcon name={MEAL_ICONS[meal]} size={18} />
    </span>
  );
}

// Kart taşanı kırptığı için satırın odak halkası içe çizilir (ilk ve son satır kartın köşesini izler).
const rowClass =
  "lm-press flex w-full items-center gap-3 px-d-16 text-left text-lm-ink transition-colors duration-200 hover:bg-[var(--tint)] focus-visible:-outline-offset-2";

// Dört öğün tek kartta, ince çizgiyle ayrılmış satırlar: dolu satır öğün detayını açar (ikon, öğün adı · saat, içerik
// özeti, kcal, ok); boş satırın tamamı o öğüne ekleme panelini açar (ikon, öğün adı ve sakin bir "+"). Satırlar sabit tür
// sırasındadır (kahvaltı, öğle, akşam, ara öğün; saat sırayı değiştirmez), özetteki kalemler kayıt saatine göre.
export function MealRows({ dayKey, entries, meals, onOpenMeal, onAddToMeal }: MealRowsProps) {
  return (
    <section aria-label="Öğünler" className="lm-rise" style={{ animationDelay: "180ms" }}>
      <ul className="glass-card m-0 list-none overflow-hidden rounded-[20px] p-0 [&>li:first-child>button]:rounded-t-[19px] [&>li:last-child>button]:rounded-b-[19px]">
        {MEAL_DISPLAY_ORDER.map((meal, index) => {
          const list = mealEntriesInOrder(entries, meal);
          const label = MEAL_LABELS[meal];
          const divider = index > 0 && "border-t border-[var(--line)]";

          if (list.length === 0) {
            return (
              <li key={meal} className={cn(divider)}>
                <button
                  type="button"
                  onClick={() => onAddToMeal(meal)}
                  aria-label={MEAL_TARGET_COPY[meal].add}
                  className={cn(rowClass, "min-h-[56px] py-d-10")}
                >
                  <MealIcon meal={meal} />
                  <span className="min-w-0 flex-1 text-lm-body font-semibold">{label}</span>
                  <SolarIcon name="add" size={18} className="flex-none text-lm-pri-text" />
                </button>
              </li>
            );
          }

          const kcal = meals.find((total) => total.meal === meal)?.kcal ?? list.reduce((sum, entry) => sum + entry.kcal, 0);
          const time = mealStartTime(list, dayKey);

          return (
            <li key={meal} className={cn(divider)}>
              <button
                type="button"
                onClick={() => onOpenMeal(meal)}
                aria-label={`${label}${time ? `, ${time}` : ""}, ${list.length} kalem, ${formatInteger(kcal)} kcal. Ayrıntıları aç`}
                className={cn(rowClass, "min-h-[62px] py-d-12 max-[359px]:gap-[10px]")}
              >
                <span className="block min-w-0 flex-1">
                  <span className="flex items-center gap-[10px] text-lm-body font-semibold">
                    <MealIcon meal={meal} />
                    <span className="min-w-0">
                      {label}
                      {time ? <span className="lm-mut whitespace-nowrap text-lm-footnote font-medium">{` · ${time}`}</span> : null}
                    </span>
                  </span>
                  <span className="lm-mut mt-[2px] line-clamp-2 pl-[40px] text-lm-footnote [overflow-wrap:anywhere]">
                    {list.map((entry) => entry.name).join(", ")}
                  </span>
                </span>
                <span className="flex-none whitespace-nowrap text-lm-body font-semibold">
                  <CountUpInteger value={kcal} /> kcal
                </span>
                {/* 360 px altında ok gizlenir (dekoratif): öğün adı ve saati tek satıra sığsın. */}
                <SolarIcon name="alt-arrow-right" size={15} className="flex-none opacity-40 max-[359px]:hidden" />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
