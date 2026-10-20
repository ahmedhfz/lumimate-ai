"use client";

import { NUTRITION_MEALS } from "@lumimate/shared";
import { MEAL_ITEM_LIMITS } from "@/lib/ai/nutrition/limits";
import { MEAL_LABELS } from "@/lib/features/nutrition/labels";
import type { MealDraft } from "@/lib/features/nutrition/meal-draft";
import { nutritionInputClassName, nutritionLabelClassName } from "@/components/nutrition/form-styles";

type MealItemFieldsProps = {
  draft: MealDraft;
  idPrefix: string;
  onChange: (draft: MealDraft) => void;
  // Öğün kartı md–xl arasında sayfanın yarısı genişliğindedir; Yiyecek/Öğün satırı orada alt alta kalır.
  inCard?: boolean;
};

const numberFields = [
  { key: "kcal", label: "Kalori (kcal)" },
  { key: "protein_g", label: "Protein (g)" },
  { key: "carbs_g", label: "Karb. (g)" },
  { key: "fat_g", label: "Yağ (g)" },
] as const;

// Tek öğün kaleminin düzenlenebilir alanları; onay kartında ve kayıtlı kalem düzenlemede ortak.
export function MealItemFields({ draft, idPrefix, onChange, inCard = false }: MealItemFieldsProps) {
  const update = <K extends keyof MealDraft>(key: K, value: MealDraft[K]) => onChange({ ...draft, [key]: value });

  return (
    <div className="grid gap-3">
      <div className={inCard ? "grid gap-3 xl:grid-cols-[minmax(0,1fr)_150px]" : "grid gap-3 sm:grid-cols-[minmax(0,1fr)_150px]"}>
        <div>
          <label htmlFor={`${idPrefix}-name`} className={nutritionLabelClassName}>Yiyecek</label>
          <input
            id={`${idPrefix}-name`}
            value={draft.name}
            maxLength={MEAL_ITEM_LIMITS.nameLength}
            onChange={(event) => update("name", event.target.value)}
            className={nutritionInputClassName}
          />
        </div>
        <div>
          <label htmlFor={`${idPrefix}-meal`} className={nutritionLabelClassName}>Öğün</label>
          <select
            id={`${idPrefix}-meal`}
            value={draft.meal}
            onChange={(event) => update("meal", event.target.value as MealDraft["meal"])}
            className={nutritionInputClassName}
          >
            {NUTRITION_MEALS.map((meal) => (
              <option key={meal} value={meal}>{MEAL_LABELS[meal]}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <div>
          <label htmlFor={`${idPrefix}-quantity`} className={nutritionLabelClassName}>Miktar</label>
          <input
            id={`${idPrefix}-quantity`}
            inputMode="decimal"
            value={draft.quantity}
            onChange={(event) => update("quantity", event.target.value)}
            className={nutritionInputClassName}
          />
        </div>
        <div>
          <label htmlFor={`${idPrefix}-unit`} className={nutritionLabelClassName}>Birim</label>
          <input
            id={`${idPrefix}-unit`}
            value={draft.unit}
            maxLength={MEAL_ITEM_LIMITS.unitLength}
            placeholder="adet"
            onChange={(event) => update("unit", event.target.value)}
            className={nutritionInputClassName}
          />
        </div>
        <div>
          <label htmlFor={`${idPrefix}-grams`} className={nutritionLabelClassName}>Gram</label>
          <input
            id={`${idPrefix}-grams`}
            inputMode="decimal"
            value={draft.grams}
            onChange={(event) => update("grams", event.target.value)}
            className={nutritionInputClassName}
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {numberFields.map((field) => (
          <div key={field.key}>
            <label htmlFor={`${idPrefix}-${field.key}`} className={nutritionLabelClassName}>{field.label}</label>
            <input
              id={`${idPrefix}-${field.key}`}
              inputMode={field.key === "kcal" ? "numeric" : "decimal"}
              value={draft[field.key]}
              onChange={(event) => update(field.key, event.target.value)}
              className={nutritionInputClassName}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
