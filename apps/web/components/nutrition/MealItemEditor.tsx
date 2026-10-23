"use client";

import type { NutritionMeal } from "@lumimate/shared";
import { TextField } from "@/components/ui/glass";
import { MEAL_ITEM_LIMITS } from "@/lib/ai/nutrition/limits";
import { MEAL_LABELS } from "@/lib/features/nutrition/labels";
import type { MealDraft } from "@/lib/features/nutrition/meal-draft";
import { MEAL_DISPLAY_ORDER } from "@/lib/features/nutrition/view-model";
import { cn } from "@/lib/utils";

type MealItemEditorProps = {
  draft: MealDraft;
  idPrefix: string;
  onChange: (draft: MealDraft) => void;
  /** Öğün seçimi (onay kartında kalemi başka öğüne taşımak, kayıtlı kalemi düzenlemek). */
  showMeal?: boolean;
};

const field = "h-12 rounded-[14px] pl-3 pr-2";

type MealSlotPickerProps = { value: NutritionMeal; onChange: (meal: NutritionMeal) => void; className?: string };

// Öğün seçimi (P2/P3 "Öğün ekle" paneli): dört eşit hap, seçili olan dolu birincil. 360 px altında iki kolon.
// Seçiliyken cam sınıfı verilmez ("Şeffaflığı azalt" cam zeminini düzleştirir, seçim rengi kaybolmasın).
export function MealSlotPicker({ value, onChange, className }: MealSlotPickerProps) {
  return (
    <div role="group" aria-label="Öğün" className={cn("grid grid-cols-4 gap-[6px] max-[359px]:grid-cols-2 lg:gap-2", className)}>
      {MEAL_DISPLAY_ORDER.map((meal) => {
        const on = value === meal;
        return (
          <button
            key={meal}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(meal)}
            className={cn(
              "h-11 min-w-0 whitespace-nowrap rounded-full border px-1 text-[13px] font-[650] transition-[background-color,color] duration-200 lg:text-[14px]",
              on ? "border-transparent bg-[var(--pri)] text-[var(--on-pri)]" : "glass-tint lm-hv text-lm-ink",
            )}
          >
            {MEAL_LABELS[meal]}
          </button>
        );
      })}
    </div>
  );
}

const numberFields = [
  { key: "kcal", label: "Kalori (kcal)", inputMode: "numeric" },
  { key: "protein_g", label: "Protein (g)", inputMode: "decimal" },
  { key: "carbs_g", label: "Karb. (g)", inputMode: "decimal" },
  { key: "fat_g", label: "Yağ (g)", inputMode: "decimal" },
] as const;

// Tek öğün kaleminin düzenlenebilir alanları (cam form): onay kartında AI önerisini düzeltmek ve kayıtlı kalemi
// güncellemek için. Değerler metin tutulur; doğrulama meal-draft.ts validateMealDraft ile kayıtta yapılır.
export function MealItemEditor({ draft, idPrefix, onChange, showMeal = true }: MealItemEditorProps) {
  const update = <K extends keyof MealDraft>(key: K, value: MealDraft[K]) => onChange({ ...draft, [key]: value });

  return (
    <div className="grid gap-3">
      <TextField
        id={`${idPrefix}-name`}
        label="Yiyecek"
        showLabel
        value={draft.name}
        maxLength={MEAL_ITEM_LIMITS.nameLength}
        autoComplete="off"
        onChange={(event) => update("name", event.target.value)}
        fieldClassName={field}
      />

      {showMeal ? <MealSlotPicker value={draft.meal} onChange={(meal) => update("meal", meal)} /> : null}

      <div className="grid grid-cols-3 gap-2">
        <TextField
          id={`${idPrefix}-quantity`}
          label="Miktar"
          showLabel
          inputMode="decimal"
          value={draft.quantity}
          onChange={(event) => update("quantity", event.target.value)}
          fieldClassName={field}
        />
        <TextField
          id={`${idPrefix}-unit`}
          label="Birim"
          showLabel
          value={draft.unit}
          placeholder="adet"
          maxLength={MEAL_ITEM_LIMITS.unitLength}
          onChange={(event) => update("unit", event.target.value)}
          fieldClassName={field}
        />
        <TextField
          id={`${idPrefix}-grams`}
          label="Gram"
          showLabel
          inputMode="decimal"
          value={draft.grams}
          onChange={(event) => update("grams", event.target.value)}
          fieldClassName={field}
        />
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {numberFields.map((item) => (
          <TextField
            key={item.key}
            id={`${idPrefix}-${item.key}`}
            label={item.label}
            showLabel
            inputMode={item.inputMode}
            value={draft[item.key]}
            onChange={(event) => update(item.key, event.target.value)}
            fieldClassName={field}
          />
        ))}
      </div>
    </div>
  );
}
