"use client";

import { FormEvent, useEffect, useId, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { Info, Trash2, X } from "lucide-react";
import type { MutationResult } from "@lumimate/shared";
import type { MealParseItem, MealParseResult } from "@/lib/ai/nutrition/meal-parser";
import { formatNumber } from "@/lib/features/nutrition/labels";
import {
  isCorrectedItem,
  sumValidDrafts,
  toMealDraft,
  validateMealDraft,
  type MealDraft,
} from "@/lib/features/nutrition/meal-draft";
import type { ConfirmedMealItem } from "@/lib/features/nutrition/services/client";
import { Button } from "@/components/ui/Button";
import { MealItemFields } from "@/components/nutrition/MealItemFields";
import { nutritionIconButtonClassName } from "@/components/nutrition/form-styles";
import { modalBackdropVariants, modalSurfaceVariants } from "@/lib/motion-presets";

export type MealConfirmRequest = {
  rawText: string;
  result: MealParseResult;
};

type MealConfirmDialogProps = {
  request: MealConfirmRequest | null;
  onClose: () => void;
  onConfirm: (items: ConfirmedMealItem[], rawText: string) => Promise<MutationResult<{ libraryFailures: number }>>;
  onSaved: (message: string) => void;
};

type ConfirmItem = {
  draft: MealDraft;
  original: MealParseItem;
  saveToLibrary: boolean;
};

function toConfirmItems(result: MealParseResult): ConfirmItem[] {
  return result.items.map((item, index) => ({
    draft: toMealDraft(item, `item-${index}`),
    original: item,
    saveToLibrary: false,
  }));
}

/**
 * AI'ın önerdiği kalemlerin onay kartı. Kullanıcı kalemleri düzenler/çıkarır; kayıt yalnız "Ekle" ile yapılır.
 */
export function MealConfirmDialog({ request, onClose, onConfirm, onSaved }: MealConfirmDialogProps) {
  const titleId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [items, setItems] = useState<ConfirmItem[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState("");
  const [saving, setSaving] = useState(false);
  const open = request !== null;

  useEffect(() => {
    if (!request) return;
    setItems(toConfirmItems(request.result));
    setErrors({});
    setSubmitError("");
    setSaving(false);
    window.requestAnimationFrame(() => headingRef.current?.focus());
  }, [request]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose, open, saving]);

  const totals = sumValidDrafts(items.map((item) => item.draft));

  const updateItem = (key: string, patch: Partial<ConfirmItem>) => {
    setItems((current) => current.map((item) => (item.draft.key === key ? { ...item, ...patch } : item)));
    setErrors((current) => {
      if (!current[key]) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  };

  const removeItem = (key: string) => {
    setItems((current) => current.filter((item) => item.draft.key !== key));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!request || saving || items.length === 0) return;

    const nextErrors: Record<string, string> = {};
    const confirmed: ConfirmedMealItem[] = [];

    for (const item of items) {
      const validated = validateMealDraft(item.draft);
      if (!validated.ok) {
        nextErrors[item.draft.key] = validated.error;
        continue;
      }
      confirmed.push({
        values: validated.value,
        libraryFoodId: item.original.library_food_id,
        saveToLibrary: item.saveToLibrary && isCorrectedItem(validated.value, item.original),
      });
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      setSubmitError("İşaretli kalemleri düzelt.");
      return;
    }

    setSaving(true);
    setSubmitError("");
    const result = await onConfirm(confirmed, request.rawText);
    setSaving(false);

    if (!result.ok) {
      setSubmitError(result.error);
      return;
    }

    const libraryNote = result.data.libraryFailures > 0 ? " Bazı düzeltmeler kütüphaneye kaydedilemedi." : "";
    onSaved(`${confirmed.length} kalem eklendi.${libraryNote}`);
  };

  return (
    <MotionConfig reducedMotion="user">
      <AnimatePresence>
        {request ? (
          <motion.div
            className="fixed inset-0 z-[60] grid items-end bg-[#17133A]/28 backdrop-blur-sm sm:place-items-center sm:px-4 sm:py-6"
            variants={modalBackdropVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
          >
            <motion.form
              role="dialog"
              aria-modal="true"
              aria-labelledby={titleId}
              onSubmit={handleSubmit}
              className="theme-scrollbar max-h-[92vh] w-full max-w-[640px] origin-bottom overflow-y-auto rounded-t-[20px] border border-border bg-[var(--surface-flat)] p-4 shadow-card sm:max-h-full sm:rounded-[24px] sm:p-5"
              variants={modalSurfaceVariants}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 id={titleId} ref={headingRef} tabIndex={-1} className="text-xl font-semibold text-ink outline-none">
                    Öğünü onayla
                  </h2>
                  <p className="mt-1 break-words text-sm text-muted">“{request.rawText}”</p>
                </div>
                <button type="button" onClick={onClose} disabled={saving} aria-label="Kapat" className={nutritionIconButtonClassName}>
                  <X size={20} />
                </button>
              </div>

              {request.result.notes ? (
                <p className="mt-4 flex gap-2 rounded-[16px] bg-lilac/70 p-3 text-sm text-ink">
                  <Info size={18} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
                  <span><span className="font-semibold">AI notu:</span> {request.result.notes}</span>
                </p>
              ) : null}

              {items.length === 0 ? (
                <p className="mt-4 rounded-[16px] border border-dashed border-border p-4 text-center text-sm text-muted">
                  Eklenecek kalem yok. Metni değiştirip tekrar dene.
                </p>
              ) : (
                <ul className="mt-4 space-y-3">
                  {items.map((item, index) => {
                    const validated = validateMealDraft(item.draft);
                    const corrected = validated.ok && isCorrectedItem(validated.value, item.original);
                    const error = errors[item.draft.key];

                    return (
                      <li key={item.draft.key} className="rounded-[18px] border border-border p-3">
                        <div className="mb-2 flex items-center justify-between gap-2">
                          <p className="text-sm font-semibold text-ink">Kalem {index + 1}</p>
                          <button
                            type="button"
                            onClick={() => removeItem(item.draft.key)}
                            aria-label={`${item.draft.name || `Kalem ${index + 1}`} kalemini çıkar`}
                            className={nutritionIconButtonClassName}
                          >
                            <Trash2 size={18} />
                          </button>
                        </div>
                        <MealItemFields
                          draft={item.draft}
                          idPrefix={`confirm-${item.draft.key}`}
                          onChange={(draft) => updateItem(item.draft.key, { draft })}
                        />
                        {corrected ? (
                          <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium text-ink">
                            <input
                              type="checkbox"
                              checked={item.saveToLibrary}
                              onChange={(event) => updateItem(item.draft.key, { saveToLibrary: event.target.checked })}
                              className="h-5 w-5 accent-[rgb(var(--color-primary))]"
                            />
                            Düzeltmeyi kütüphaneme kaydet
                          </label>
                        ) : null}
                        {error ? <p className="mt-2 text-sm font-semibold text-rose" role="alert">{error}</p> : null}
                      </li>
                    );
                  })}
                </ul>
              )}

              <div className="sticky bottom-0 -mx-4 -mb-4 mt-4 border-t border-border bg-[var(--surface-flat)] px-4 py-3 sm:-mx-5 sm:-mb-5 sm:px-5">
                <p className="text-sm text-muted">
                  Toplam <span className="font-semibold text-ink">{formatNumber(totals.kcal)} kcal</span> · P {formatNumber(totals.protein_g)} g · K {formatNumber(totals.carbs_g)} g · Y {formatNumber(totals.fat_g)} g
                </p>
                {submitError ? <p className="mt-2 text-sm font-semibold text-rose" role="alert">{submitError}</p> : null}
                <div className="mt-3 flex gap-2">
                  <Button variant="secondary" size="lg" className="flex-1" onClick={onClose} disabled={saving}>
                    Vazgeç
                  </Button>
                  <Button type="submit" size="lg" className="flex-1" disabled={saving || items.length === 0}>
                    {saving ? "Ekleniyor..." : "Ekle"}
                  </Button>
                </div>
              </div>
            </motion.form>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </MotionConfig>
  );
}
