"use client";

import { useEffect, useRef, useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import type { MutationResult, NutritionDaySummary, NutritionMeal } from "@lumimate/shared";
import { MEAL_LABELS, formatNumber } from "@/lib/features/nutrition/labels";
import { entryToMealDraft, validateMealDraft, type MealDraft, type MealDraftValues } from "@/lib/features/nutrition/meal-draft";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { MealItemFields } from "@/components/nutrition/MealItemFields";
import { nutritionIconButtonClassName } from "@/components/nutrition/form-styles";

type MealEntry = NutritionDaySummary["entries"][number];

type MealSectionCardProps = {
  meal: NutritionMeal;
  entries: MealEntry[];
  totalKcal: number;
  onUpdate: (entry: MealEntry, values: MealDraftValues) => Promise<MutationResult<void>>;
  onDelete: (entry: MealEntry) => Promise<MutationResult<void>>;
};

function describeAmount(entry: MealEntry) {
  const parts = [
    entry.quantity !== null ? [formatNumber(entry.quantity), entry.unit].filter(Boolean).join(" ") : entry.unit,
    entry.grams !== null ? `${formatNumber(entry.grams)} g` : null,
  ].filter(Boolean);
  return parts.join(" · ");
}

export function MealSectionCard({ meal, entries, totalKcal, onUpdate, onDelete }: MealSectionCardProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<MealDraft | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const cancelDeleteRef = useRef<HTMLButtonElement>(null);
  // Düzenlenen/silinmek üzere seçilen kalem yenilemede listeden çıktıysa (başka sekme, gün değişimi) seçim yok sayılır.
  const activeEditingId = entries.some((entry) => entry.id === editingId) ? editingId : null;

  // Silme onayı açılınca odak "Vazgeç"e geçer; kaybolan ikon butonuyla odak sayfa başına düşmez.
  useEffect(() => {
    if (confirmDeleteId) cancelDeleteRef.current?.focus();
  }, [confirmDeleteId]);

  const startEdit = (entry: MealEntry) => {
    setEditingId(entry.id);
    setDraft(entryToMealDraft(entry));
    setConfirmDeleteId(null);
    setError("");
  };

  const cancelEdit = () => {
    setEditingId(null);
    setDraft(null);
    setError("");
  };

  const saveEdit = async (entry: MealEntry) => {
    if (!draft || busy) return;
    const validated = validateMealDraft(draft);
    if (!validated.ok) {
      setError(validated.error);
      return;
    }

    setBusy(true);
    const result = await onUpdate(entry, validated.value);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    cancelEdit();
  };

  const confirmDelete = async (entry: MealEntry) => {
    if (busy) return;
    setBusy(true);
    setError("");
    const result = await onDelete(entry);
    setBusy(false);
    if (!result.ok) setError(result.error);
    setConfirmDeleteId(null);
  };

  return (
    <Card className="p-4" padding="none">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold text-ink">{MEAL_LABELS[meal]}</h2>
        <p className="text-sm font-semibold text-primary">{formatNumber(totalKcal)} kcal</p>
      </div>

      {entries.length === 0 ? (
        <p className="mt-2 text-sm text-muted">Henüz kayıt yok.</p>
      ) : (
        <ul className="mt-2 divide-y divide-border">
          {entries.map((entry) => {
            const amount = describeAmount(entry);

            if (activeEditingId === entry.id && draft) {
              return (
                <li key={entry.id} className="py-3">
                  <MealItemFields draft={draft} idPrefix={`edit-${entry.id}`} onChange={setDraft} inCard />
                  {error ? <p className="mt-2 text-sm font-semibold text-rose" role="alert">{error}</p> : null}
                  <div className="mt-3 flex gap-2">
                    <Button variant="secondary" className="flex-1" onClick={cancelEdit} disabled={busy}>Vazgeç</Button>
                    <Button className="flex-1" onClick={() => saveEdit(entry)} disabled={busy}>
                      {busy ? "Kaydediliyor..." : "Kaydet"}
                    </Button>
                  </div>
                </li>
              );
            }

            return (
              <li key={entry.id} className="flex items-center gap-2 py-2">
                <div className="min-w-0 flex-1">
                  {/* Ad en fazla iki satır; nowrap kartın min-content genişliğini şişirmez. */}
                  <p className="line-clamp-2 text-sm font-semibold text-ink [overflow-wrap:anywhere]">{entry.name}</p>
                  <p className="truncate text-xs text-muted">
                    {formatNumber(entry.kcal)} kcal{amount ? ` · ${amount}` : ""}
                  </p>
                </div>
                {confirmDeleteId === entry.id ? (
                  <div className="flex shrink-0 gap-2">
                    <Button
                      ref={cancelDeleteRef}
                      size="sm"
                      variant="secondary"
                      className="h-11"
                      onClick={() => setConfirmDeleteId(null)}
                      disabled={busy}
                      aria-label={`${entry.name} silmekten vazgeç`}
                    >
                      Vazgeç
                    </Button>
                    <Button
                      size="sm"
                      className="h-11 min-w-11 bg-none bg-rose"
                      onClick={() => confirmDelete(entry)}
                      disabled={busy}
                      aria-label={`${entry.name} kalemini sil`}
                    >
                      Sil
                    </Button>
                  </div>
                ) : (
                  <div className="flex shrink-0">
                    <button
                      type="button"
                      onClick={() => startEdit(entry)}
                      aria-label={`${entry.name} kalemini düzenle`}
                      className={nutritionIconButtonClassName}
                      disabled={busy || activeEditingId !== null}
                    >
                      <Pencil size={18} />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDeleteId(entry.id);
                        setError("");
                      }}
                      aria-label={`${entry.name} kalemini sil`}
                      className={nutritionIconButtonClassName}
                      disabled={busy || activeEditingId !== null}
                    >
                      <Trash2 size={18} />
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {error && activeEditingId === null ? <p className="mt-2 text-sm font-semibold text-rose" role="alert">{error}</p> : null}
    </Card>
  );
}
