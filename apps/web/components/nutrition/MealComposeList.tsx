"use client";

import { useRef, useState } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { Sheet } from "@/components/ui/glass";
import type { ReferenceOption } from "@/lib/ai/nutrition/grounding";
import { countLabel, itemTotals, parseGrams, type ComposeDuplicate, type ComposeItem } from "@/lib/features/nutrition/meal-compose";
import { formatInteger } from "@/lib/features/nutrition/view-model";
import { cn } from "@/lib/utils";
import { FoodName } from "./MealAddSteps";
import styles from "./nutrition.module.css";

// Öğün taslağının sade satırları (canvas "T"): ad, gram kutusu, kcal, çıkar. Ad yalnız birden fazla eşleşmesi olan
// kalemde dokunulabilir ("Bunu mu demek istedin?"). Kaynak adı, porsiyon önerisi ve açıklama gösterilmez; yalnız
// tahmini gram ya da değer "tahmini", çiğ ağırlık "çiğ" diye işaretlenir. Dar listede (320 px altı) ad tam genişlikte
// üstte, gram ve kcal altta durur (ad harf harf kırılmasın).

type MealComposeListProps = {
  items: ComposeItem[];
  /** Kalem başına gram kutusunun metni (yazılırken boş ya da geçersiz olabilir). */
  gramsText: Record<string, string>;
  invalidKey: string | null;
  onGrams: (key: string, text: string) => void;
  onRemove: (key: string) => void;
  onAlternative: (key: string, option: ReferenceOption) => void;
  /** "Yiyecek ekle": kutuya odaklanır. */
  onAddMore: () => void;
  /** Kalemler farklı öğünlere yazılacaksa satırda öğün adı. */
  mealLabel?: (item: ComposeItem) => string | null;
  /** Taslakta ikinci kez eklenen kalemler: iki satır vurgulanır, sonrakinde "Birleştir" / "Ayrı kalsın" çıkar. */
  duplicates?: readonly ComposeDuplicate[];
  onMerge?: (duplicate: ComposeDuplicate) => void;
  onKeepApart?: (key: string) => void;
  /** Liste tam ekran kameranın içindeyse "Bunu mu demek istedin?" paneli kameranın üstünde açılır. */
  elevated?: boolean;
};

export function MealComposeList({
  items,
  gramsText,
  invalidKey,
  onGrams,
  onRemove,
  onAlternative,
  onAddMore,
  mealLabel,
  duplicates = [],
  onMerge,
  onKeepApart,
  elevated = false,
}: MealComposeListProps) {
  // Panel kapanış geçişinde de son kalemi gösterir (liste boşalıp zıplamasın).
  const [altItem, setAltItem] = useState<ComposeItem | null>(null);
  const [altOpen, setAltOpen] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);
  const addMoreRef = useRef<HTMLButtonElement>(null);
  const duplicateOf = new Map(duplicates.map((duplicate) => [duplicate.key, duplicate]));
  const involved = new Set(duplicates.flatMap((duplicate) => [duplicate.key, duplicate.of]));

  // Çıkarılan satırın düğmesi kaybolunca odak body'ye düşmesin: aynı sıradaki (yoksa son) satırın çıkar düğmesine,
  // liste boşaldıysa "Ekle"ye geçer.
  const focusRowAfter = (index: number) =>
    window.requestAnimationFrame(() => {
      const buttons = listRef.current?.querySelectorAll<HTMLButtonElement>("button[data-remove]") ?? [];
      (buttons[Math.min(index, buttons.length - 1)] ?? addMoreRef.current)?.focus({ preventScroll: true });
    });

  const remove = (key: string, index: number) => {
    onRemove(key);
    focusRowAfter(index);
  };

  return (
    <>
      <ul ref={listRef} className={cn("flex flex-col gap-2", styles.composeList)}>
        {items.map((item, index) => {
          const text = gramsText[item.key] ?? (item.grams === null ? "" : String(item.grams));
          const totals = itemTotals(item);
          const count = countLabel(item);
          const estimated = item.estimated || item.gramsEstimated;
          const sub = [item.per100 ? count : "", mealLabel?.(item) ?? "", estimated ? "tahmini" : ""].filter(Boolean).join(" · ");
          const hasAlternatives = item.alternatives.length > 1;
          const inputId = `meal-compose-grams-${item.key}`;
          const duplicate = duplicateOf.get(item.key);
          return (
            <li
              key={item.key}
              className={cn(
                "glass-tint lm-rise min-h-16 rounded-[18px] py-2 pl-[14px] pr-1",
                styles.composeRow,
                involved.has(item.key) && "border-[var(--warn)]",
                invalidKey === item.key && "border-[var(--rose)]",
              )}
              style={{ animationDelay: `${Math.min(index, 6) * 60}ms` }}
            >
              <div className={cn("min-w-0", styles.composeMain)}>
                {hasAlternatives ? (
                  <button
                    type="button"
                    onClick={() => {
                      setAltItem(item);
                      setAltOpen(true);
                    }}
                    aria-label={`${item.name}. Başka bir eşleşme seç`}
                    className="flex max-w-full items-center gap-1 text-left text-lm-body font-medium text-lm-ink"
                  >
                    <span className="line-clamp-3 [overflow-wrap:anywhere]">
                      <FoodName name={item.name} />
                    </span>
                    <SolarIcon name="alt-arrow-down" size={14} className="flex-none text-lm-ink2" />
                  </button>
                ) : (
                  <p className="line-clamp-3 text-lm-body font-medium [overflow-wrap:anywhere]">
                    <FoodName name={item.name} />
                  </p>
                )}
                {sub ? (
                  <p className={`mt-[2px] text-lm-caption font-medium ${estimated ? "text-lm-warn-text" : "text-lm-ink2"}`}>{sub}</p>
                ) : null}
              </div>
              {item.per100 ? (
                <label
                  htmlFor={inputId}
                  className={cn(
                    "glass-control flex h-[42px] w-[86px] items-center gap-[3px] rounded-[12px] px-[10px] focus-within:border-[var(--pri)] focus-within:shadow-[0_0_0_3px_rgba(109,74,255,0.18)]",
                    styles.composeGrams,
                  )}
                >
                  <span className="sr-only">{`${item.name} miktarı (${item.unit})`}</span>
                  <input
                    id={inputId}
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    value={text}
                    onChange={(event) => onGrams(item.key, event.target.value)}
                    aria-invalid={parseGrams(text) === null || undefined}
                    className="w-full min-w-0 bg-transparent text-right text-lm-input font-semibold text-lm-ink outline-none focus-visible:outline-none"
                  />
                  <span className="flex-none text-lm-caption font-medium text-lm-ink2">{item.unit}</span>
                </label>
              ) : (
                <span className={cn("whitespace-nowrap text-lm-footnote font-medium text-lm-ink2", styles.composeGrams)}>{count || "1 porsiyon"}</span>
              )}
              <span className={cn("text-right", styles.composeKcal)}>
                <span className="block text-lm-body font-semibold">{formatInteger(totals.kcal)}</span>
                <span className="lm-mut block text-lm-caption font-medium">kcal</span>
              </span>
              <button
                type="button"
                data-remove=""
                onClick={() => remove(item.key, index)}
                aria-label={`${item.name} öğünden çıkar`}
                className={cn("grid h-11 w-11 place-items-center rounded-full text-lm-ink2", styles.composeRemove)}
              >
                <SolarIcon name="close" size={16} />
              </button>
              {duplicate && (onMerge || onKeepApart) ? (
                <div className={cn("flex flex-wrap items-center gap-x-1 pr-2", styles.composeNote)}>
                  <span className="mr-auto flex items-center gap-[6px] text-lm-footnote font-medium text-lm-warn-text">
                    <SolarIcon name="danger-triangle" size={16} className="flex-none" />
                    Taslakta zaten var
                  </span>
                  {duplicate.mergeable && onMerge ? (
                    <button
                      type="button"
                      className="lm-link"
                      aria-label={`${item.name} kalemlerini birleştir`}
                      onClick={() => {
                        onMerge(duplicate);
                        // Satır kalkar; odak birleşen (ilk) kalemin satırına gider.
                        focusRowAfter(Math.max(0, items.findIndex((other) => other.key === duplicate.of)));
                      }}
                    >
                      Birleştir
                    </button>
                  ) : null}
                  {onKeepApart ? (
                    <button type="button" className="lm-link" aria-label={`${item.name} ayrı kalsın`} onClick={() => onKeepApart(item.key)}>
                      Ayrı kalsın
                    </button>
                  ) : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>

      <button
        ref={addMoreRef}
        type="button"
        onClick={onAddMore}
        className="lm-press mt-2 flex h-[52px] w-full items-center justify-center gap-[6px] rounded-[18px] border-[1.5px] border-dashed border-[var(--glass-border)] text-lm-body font-medium text-lm-pri-text"
      >
        <SolarIcon name="add" size={18} />
        Yiyecek ekle
      </button>

      <Sheet open={altOpen} onClose={() => setAltOpen(false)} title="Bunu mu demek istedin?" elevated={elevated}>
        <ul className="flex flex-col gap-2">
          {(altItem?.alternatives ?? []).map((option) => {
            const on = altItem !== null && option.id === altItem.referenceId;
            return (
              <li key={option.id}>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    if (altItem) onAlternative(altItem.key, option);
                    setAltOpen(false);
                  }}
                  className={cn(
                    "glass-tint lm-press flex min-h-14 w-full items-center gap-3 rounded-[18px] border-[1.5px] px-[14px] py-2 text-left text-lm-ink",
                    on ? "border-[var(--pri)]" : "border-[var(--glass-border)]",
                  )}
                >
                  <span className="min-w-0 flex-1 text-lm-body font-medium [overflow-wrap:anywhere]">
                    <FoodName name={option.name} />
                  </span>
                  <span className="lm-mut flex-none text-lm-footnote font-medium">{`100 g · ${formatInteger(option.per100.kcal)} kcal`}</span>
                  <span
                    aria-hidden="true"
                    className={cn("grid h-[22px] w-[22px] flex-none place-items-center rounded-full border-2", on ? "border-[var(--pri)]" : "border-lm-ink2")}
                  >
                    {on ? <span className="h-[10px] w-[10px] rounded-full bg-[var(--pri)]" /> : null}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </Sheet>
    </>
  );
}
