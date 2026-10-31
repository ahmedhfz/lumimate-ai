"use client";

import { useRef, useState } from "react";
import type { MutationResult, NutritionDaySummary, NutritionMeal } from "@lumimate/shared";
import { SolarIcon } from "@/components/icons/solar";
import { Button, IconButton, Sheet } from "@/components/ui/glass";
import { MEAL_LABELS } from "@/lib/features/nutrition/labels";
import {
  editMealDraft,
  entryToMealDraft,
  startMealDraftEdit,
  validateMealDraft,
  type MealDraftEdit,
  type MealDraftValues,
} from "@/lib/features/nutrition/meal-draft";
import { describeAmount, formatInteger, formatMacroLine, mealStartTime } from "@/lib/features/nutrition/view-model";
import { MealItemEditor } from "./MealItemEditor";

type MealEntry = NutritionDaySummary["entries"][number];

type MealDetailSheetProps = {
  open: boolean;
  meal: NutritionMeal | null;
  /** Öğünün günü: saat yalnız o gün girilen kayıtlardan okunur. */
  dayKey: string;
  entries: MealEntry[];
  onClose: () => void;
  onAddToMeal: (meal: NutritionMeal) => void;
  onUpdate: (entry: MealEntry, values: MealDraftValues) => Promise<MutationResult<void>>;
  /** Silme sonrası "Geri al" toast'ını sayfa gösterir (silme toast kapanana kadar ertelenir, kalem hemen gizlenir). */
  onDelete: (entry: MealEntry) => Promise<MutationResult<void>>;
};

// Öğün detayı (P2 "Öğün detayı", P3 p12): kalemler (dokununca düzenle, çöp kutusu sil + geri al), makro özeti ve
// "Bu öğüne ekle". Kapanış animasyonu sürerken son açık öğün gösterilir (içerik boşalmaz).
export function MealDetailSheet({ open, meal, dayKey, entries, onClose, onAddToMeal, onUpdate, onDelete }: MealDetailSheetProps) {
  const [shownMeal, setShownMeal] = useState<NutritionMeal | null>(meal);
  // Düzenleme oturumu açılıştaki kayıt değerlerini tutar: gram değişince kcal/makrolar ona oranla güncellenir.
  const [editing, setEditing] = useState<{ id: string; edit: MealDraftEdit } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const listRef = useRef<HTMLUListElement>(null);

  // Açılan öğün değişince (ya da yeniden açılınca) düzenleme durumu sıfırlanır; kapanırken son öğün kalır.
  const [seen, setSeen] = useState({ open, meal });
  if (seen.open !== open || seen.meal !== meal) {
    setSeen({ open, meal });
    if (open && meal) {
      setShownMeal(meal);
      setEditing(null);
      setError("");
    }
  }

  const current = shownMeal ?? "breakfast";
  const list = entries.filter((entry) => entry.meal === current);
  const label = MEAL_LABELS[current];
  const sum = (key: "kcal" | "protein_g" | "carbs_g" | "fat_g") => list.reduce((total, entry) => total + Number(entry[key]), 0);
  const totalKcal = sum("kcal");
  const time = mealStartTime(list, dayKey);
  const activeEditing = editing && list.some((entry) => entry.id === editing.id) ? editing : null;

  const save = async (entry: MealEntry) => {
    if (!activeEditing || busyId) return;
    const validated = validateMealDraft(activeEditing.edit.draft);
    if (!validated.ok) {
      setError(validated.error);
      return;
    }
    setBusyId(entry.id);
    setError("");
    const result = await onUpdate(entry, validated.value);
    setBusyId(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setEditing(null);
  };

  const remove = async (entry: MealEntry) => {
    if (busyId) return;
    setBusyId(entry.id);
    setError("");
    const result = await onDelete(entry);
    setBusyId(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (editing?.id === entry.id) setEditing(null);
    // Silinen satırın butonu DOM'dan kalkar; odak panelde, listenin başında kalsın.
    listRef.current?.focus({ preventScroll: true });
  };

  // Alt satır: saat ve kalem sayısı; kalori mobilde sağdaki hapta, ≥1024 bu satırın sonunda. Öğün boşaldıysa (son kalem
  // silindi) alt satır ve hap gösterilmez; listedeki "Bu öğünde kalem kalmadı." yeterli.
  const title = (
    <span className="flex min-w-0 flex-col">
      <span>{label}</span>
      {list.length ? (
        // Dar ekranda satır parçaları bölünmeden kırılır: "08:15 ·" / "5 kalem".
        <span className="lm-mut mt-[2px] text-lm-footnote font-medium">
          {time ? <span className="whitespace-nowrap">{`${time} ·`}</span> : null}
          {time ? " " : null}
          <span className="whitespace-nowrap">{list.length} kalem</span>
          <span className="hidden whitespace-nowrap lg:inline">{` · ${formatInteger(totalKcal)} kcal`}</span>
        </span>
      ) : null}
    </span>
  );

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={title}
      ariaLabel={`Öğün detayı: ${label}`}
      headerExtra={
        list.length ? (
          <span className="glass-tint flex-none rounded-full px-[10px] py-[5px] text-lm-footnote font-semibold lg:hidden">
            {formatInteger(totalKcal)} kcal
          </span>
        ) : null
      }
    >
      <ul ref={listRef} tabIndex={-1} aria-label={`${label} kalemleri`} className="flex flex-col gap-2 outline-none">
        {list.map((entry) => {
          const isEditing = activeEditing?.id === entry.id;
          const amount = describeAmount(entry);
          const editorId = `meal-entry-editor-${entry.id}`;

          return (
            <li key={entry.id} className="glass-tint rounded-[16px]">
              <div className="flex min-h-14 items-center gap-[10px] py-[6px] pl-[14px] pr-1">
                <button
                  type="button"
                  aria-expanded={isEditing}
                  aria-controls={isEditing ? editorId : undefined}
                  onClick={() => {
                    setError("");
                    setEditing(isEditing ? null : { id: entry.id, edit: startMealDraftEdit(entryToMealDraft(entry)) });
                  }}
                  disabled={busyId !== null}
                  className="-my-[6px] -ml-[14px] flex min-h-14 min-w-0 flex-1 flex-col justify-center rounded-[16px] py-[6px] pl-[14px] text-left disabled:cursor-default"
                >
                  <span className="text-lm-body font-medium [overflow-wrap:anywhere]">{entry.name}</span>
                  {amount ? <span className="lm-mut text-lm-caption font-medium">{amount}</span> : null}
                  <span className="sr-only">{isEditing ? ", düzenlemeyi kapat" : ", düzenle"}</span>
                </button>
                <span className="flex-none whitespace-nowrap text-lm-body font-semibold">{formatInteger(entry.kcal)} kcal</span>
                {/* disabled yerine aria-disabled: silme sürerken ya da hata dönünce odak düğmede kalır (body'ye düşmez);
                    ikinci basışı remove() içindeki busyId koruması yutar. */}
                <IconButton
                  variant="plain"
                  label={`${entry.name} kalemini sil`}
                  onClick={() => remove(entry)}
                  aria-disabled={busyId !== null || undefined}
                  aria-busy={(busyId === entry.id && !isEditing) || undefined}
                  className="text-lm-rose-text aria-disabled:cursor-default aria-disabled:opacity-50"
                >
                  {busyId === entry.id && !isEditing ? <span aria-hidden="true" className="lm-spin h-4 w-4" /> : <SolarIcon name="trash-bin-minimalistic" size={19} />}
                </IconButton>
              </div>
              {isEditing && activeEditing ? (
                <div id={editorId} className="border-t border-lm-track px-[14px] pb-[14px] pt-3">
                  <MealItemEditor
                    draft={activeEditing.edit.draft}
                    idPrefix={`entry-${entry.id}`}
                    onChange={(key, value) =>
                      setEditing((prev) => (prev?.id === entry.id ? { ...prev, edit: editMealDraft(prev.edit, key, value) } : prev))
                    }
                  />
                  <div className="mt-3 flex gap-2">
                    <Button variant="tint" className="flex-1" onClick={() => setEditing(null)} disabled={busyId !== null}>
                      Vazgeç
                    </Button>
                    <Button className="h-11 flex-1 rounded-[16px]" onClick={() => save(entry)} loading={busyId === entry.id}>
                      Kaydet
                    </Button>
                  </div>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      {list.length === 0 ? <p className="lm-sub mx-1 mt-1">Bu öğünde kalem kalmadı.</p> : null}
      {error ? (
        <p className="lm-err" role="alert">
          {error}
        </p>
      ) : null}
      {list.length ? (
        <p className="lm-sub mx-1 mt-[10px]">{formatMacroLine(sum("protein_g"), sum("carbs_g"), sum("fat_g"))}</p>
      ) : null}
      <Button fullWidth className="mt-4" onClick={() => onAddToMeal(current)}>
        <SolarIcon name="add-circle" size={20} />
        Bu öğüne ekle
      </Button>
    </Sheet>
  );
}
