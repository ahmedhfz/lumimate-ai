"use client";

import type { NutritionMeal } from "@lumimate/shared";
import { TextField } from "@/components/ui/glass";
import { MEAL_ITEM_LIMITS } from "@/lib/ai/nutrition/limits";
import { MEAL_LABELS } from "@/lib/features/nutrition/labels";
import { parseDraftNumber, type MealDraft } from "@/lib/features/nutrition/meal-draft";
import { MEAL_DISPLAY_ORDER, formatMacroLine } from "@/lib/features/nutrition/view-model";
import { cn } from "@/lib/utils";

type MealItemEditorProps = {
  draft: MealDraft;
  idPrefix: string;
  /** Tek alan değişimi; türetilen alanları (gram → kcal/makro) çağıran hesaplar (meal-draft.ts editMealDraft). */
  onChange: <K extends keyof MealDraft>(key: K, value: MealDraft[K]) => void;
  /** Öğün seçimi (kayıtlı kalemi başka öğüne taşımak için). */
  showMeal?: boolean;
  /** false: yalnız gram, canlı makro satırı ve öğün; true: ad, miktar, birim, kalori ve makrolar da. Varsayılan true. */
  expanded?: boolean;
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
              "h-11 min-w-0 whitespace-nowrap rounded-full border px-1 font-medium transition-[background-color,color] duration-200",
              on ? "border-transparent bg-[var(--pri)] text-[var(--on-pri)]" : "glass-tint lm-hv text-lm-ink",
            )}
          >
            <span className="text-lm-footnote lg:text-lm-body">{MEAL_LABELS[meal]}</span>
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

/** Taslaktaki makrolar ("P 5,1 g · K 0,6 g · Y 7,6 g"); boş ya da geçersiz alan 0 sayılır. */
function draftMacroLine(draft: MealDraft) {
  const read = (value: string) => {
    const parsed = parseDraftNumber(value);
    return parsed === null || Number.isNaN(parsed) ? 0 : parsed;
  };
  return formatMacroLine(read(draft.protein_g), read(draft.carbs_g), read(draft.fat_g));
}

// Kayıtlı öğün kaleminin düzenlenebilir alanları (cam form, öğün detayı). Varsayılan sade görünüm (`expanded` false):
// gram kutusu ve yanında gramla canlı güncellenen makrolar, altında öğün; kalori satırın başlığında canlı görünür.
// Tüm alanlar açılınca ad, miktar, birim, kalori ve makrolar da düzenlenir. Değerler metin tutulur; doğrulama
// meal-draft.ts validateMealDraft ile kayıtta yapılır.
export function MealItemEditor({ draft, idPrefix, onChange: update, showMeal = true, expanded = true }: MealItemEditorProps) {
  const grams = (
    <TextField
      id={`${idPrefix}-grams`}
      label="Gram"
      showLabel
      inputMode="decimal"
      value={draft.grams}
      onChange={(event) => update("grams", event.target.value)}
      fieldClassName={field}
    />
  );
  const mealPicker = showMeal ? <MealSlotPicker value={draft.meal} onChange={(meal) => update("meal", meal)} /> : null;

  if (!expanded) {
    return (
      <div className="grid gap-3">
        <div className="grid grid-cols-[minmax(0,128px)_minmax(0,1fr)] items-end gap-3">
          {grams}
          {/* Canlı makrolar: gram değişince açılıştaki değerlere oranla güncellenir (editMealDraft). Kalori satırın
              başlığında canlı duyurulur; burası ikinci kez duyurmaz. */}
          <p className="lm-mut pb-[14px] text-lm-footnote font-medium">
            <span className="sr-only">Makrolar: </span>
            {draftMacroLine(draft)}
          </p>
        </div>
        {mealPicker}
      </div>
    );
  }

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

      {mealPicker}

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
        {grams}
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
