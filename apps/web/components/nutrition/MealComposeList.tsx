"use client";

import { useRef, useState } from "react";
import type { MealFatLevel } from "@lumimate/shared";
import { SolarIcon } from "@/components/icons/solar";
import { SegmentedControl, Sheet } from "@/components/ui/glass";
import type { ReferenceOption } from "@/lib/ai/nutrition/grounding";
import { FAT_LEVEL_LABELS, FAT_LEVELS, fatShiftLabel } from "@/lib/features/nutrition/fat-level";
import {
  countLabel,
  itemFatShift,
  itemTotals,
  parseGrams,
  type ComposeDuplicate,
  type ComposeItem,
} from "@/lib/features/nutrition/meal-compose";
import { formatInteger } from "@/lib/features/nutrition/view-model";
import { cn } from "@/lib/utils";
import { FoodName } from "./MealAddSteps";
import styles from "./nutrition.module.css";

// Öğün taslağının sade satırları (canvas "T"): ince çizgiyle ayrılmış ad, gram kutusu, kcal, çıkar. Mükerrer ya da
// geçersiz kalemin satırı yumuşak uyarı zeminiyle ayrılır. Ad yalnız birden fazla eşleşmesi olan
// kalemde dokunulabilir ("Bunu mu demek istedin?"). Kaynak adı, porsiyon önerisi ve açıklama gösterilmez; yalnız
// tahmini gram ya da değer "tahmini", çiğ ağırlık "çiğ" diye işaretlenir. Telefon genişliğinde (liste 400 px'ten dar) ad
// tam satırda üstte, porsiyon notu, gram ve kcal altta durur (ad dar sütuna sıkışıp kesilmesin).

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
  /**
   * Yağ sorusu: verilirse yağ sorulan kalemin (`item.fat`) altında "Yağ: Az · Normal · Bol" seçimi çıkar. Seçim kalemin
   * kalorisini ve yağını hemen değiştirir; dokunulmazsa normal kalır.
   */
  onFatLevel?: (key: string, level: MealFatLevel) => void;
  /** "Yiyecek ekle" düğmesinin metni (tarifte "Malzeme ekle"). */
  addMoreLabel?: string;
  /** Liste altında "Yiyecek ekle" düğmesi (tarifin yağ listesinde yok). */
  showAddMore?: boolean;
  /**
   * Kendi birimiyle eklenen tarif kaleminin miktar kutusu ("1,5" kepçe): yazı `gramsText`te tutulur, sayıya çevirmek
   * çağırana aittir.
   */
  onPortionText?: (key: string, text: string) => void;
};

const FAT_OPTIONS = FAT_LEVELS.map((level) => ({ value: level, label: FAT_LEVEL_LABELS[level] }));

/**
 * Kalemin yağ sorusu: solda "Yağ" ve seçimin farkı ("+12 g yağ · +108 kcal"; seviye kullanıcının bu yemekteki son
 * seçiminden geldiyse "son seçimin"), sağda üç seçenek. Seçili seçenek kalkık nötr yüzeydir (renk anlamı taşımaz).
 */
function FatLevelRow({ item, onChange }: { item: ComposeItem; onChange: (level: MealFatLevel) => void }) {
  if (!item.fat) return null;
  const shift = fatShiftLabel(itemFatShift(item));
  const detail = [item.fat.remembered ? "son seçimin" : "", shift].filter(Boolean).join(" · ");
  return (
    <div className={styles.composeFat}>
      <div className="flex items-center gap-3">
        <span className="min-w-0 flex-1 text-lm-footnote font-medium text-lm-ink">Yağ</span>
        <SegmentedControl
          label={`${item.name} yağı`}
          options={FAT_OPTIONS}
          value={item.fat.level}
          onChange={onChange}
          // "Normal" 15 px'te ~64 px: üç eşit parça kırpılmadan sığar (360 px altı ekranda kenar boşlukları daralır).
          className="w-[216px] flex-none max-[359px]:w-[200px]"
        />
      </div>
      {/* Seçimin farkı seçimin altında tek satır; dar ekranda yalnız "·"dan sonra kırılır. */}
      {detail ? (
        <p className="mt-1 text-right text-lm-caption font-medium text-lm-ink2" aria-live="polite">
          {detail.split(" · ").map((part, index, parts) => (
            <span key={part}>
              <span className="whitespace-nowrap">{index < parts.length - 1 ? `${part} ·` : part}</span>
              {index < parts.length - 1 ? " " : ""}
            </span>
          ))}
        </p>
      ) : null}
    </div>
  );
}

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
  onFatLevel,
  addMoreLabel = "Yiyecek ekle",
  showAddMore = true,
  onPortionText,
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
      <ul ref={listRef} className={cn("m-0 flex list-none flex-col p-0", styles.composeList)}>
        {items.map((item, index) => {
          const portion = item.portion;
          const text =
            gramsText[item.key] ??
            (portion ? portion.count.toLocaleString("tr-TR", { maximumFractionDigits: 2 }) : item.grams === null ? "" : String(item.grams));
          const totals = itemTotals(item);
          const count = countLabel(item);
          const estimated = item.estimated || item.gramsEstimated;
          // Tarif porsiyonunun gramı biliniyorsa alt satırda (miktar kutusu kendi birimini yazar).
          const portionGrams = portion?.gramsPerUnit && portion.count > 0 ? `${formatInteger(portion.gramsPerUnit * portion.count)} g` : "";
          const sub = [item.per100 ? count : portionGrams, mealLabel?.(item) ?? "", estimated ? "tahmini" : ""].filter(Boolean).join(" · ");
          const hasAlternatives = item.alternatives.length > 1;
          const inputId = `meal-compose-grams-${item.key}`;
          const duplicate = duplicateOf.get(item.key);
          return (
            <li
              key={item.key}
              className={cn(
                "lm-rise min-h-16 py-[10px]",
                styles.composeRow,
                index > 0 && "border-t border-[var(--line)]",
                involved.has(item.key) && styles.composeFlag,
                invalidKey === item.key && styles.composeBad,
              )}
              style={{ animationDelay: `${Math.min(index, 6) * 60}ms` }}
            >
              <div className={cn("min-w-0", styles.composeMain)}>
                <div className={styles.composeName}>
                  {hasAlternatives ? (
                    // Tek satırlık ad 21 px: dikey 12 px dolgu + negatif kenar boşluğu dokunma alanını 45 px yapar, satır
                    // yüksekliği değişmez (konumlandırılmamış kalır: alttaki gram kutusunun dokunuşunu çalmaz).
                    <button
                      type="button"
                      onClick={() => {
                        setAltItem(item);
                        setAltOpen(true);
                      }}
                      aria-label={`${item.name}. Başka bir eşleşme seç`}
                      className="-my-3 flex max-w-full items-center gap-1 py-3 text-left text-lm-body font-medium text-lm-ink"
                    >
                      <span className="line-clamp-3 min-w-0 [overflow-wrap:anywhere]">
                        <FoodName name={item.name} />
                      </span>
                      <SolarIcon name="alt-arrow-down" size={14} className="flex-none text-lm-ink2" />
                    </button>
                  ) : (
                    <p className="line-clamp-3 text-lm-body font-medium [overflow-wrap:anywhere]">
                      <FoodName name={item.name} />
                    </p>
                  )}
                </div>
                {sub ? (
                  <p className={cn("text-lm-caption font-medium", estimated ? "text-lm-warn-text" : "text-lm-ink2", styles.composeSub)}>{sub}</p>
                ) : null}
              </div>
              {portion && onPortionText ? (
                <label
                  htmlFor={inputId}
                  className={cn(
                    "flex h-[42px] min-w-[86px] items-center gap-[4px] rounded-[12px] border border-[var(--line)] bg-[var(--tint)] px-[10px] transition-[border-color,box-shadow] duration-200 focus-within:border-[var(--pri)] focus-within:shadow-[0_0_0_3px_rgba(109,74,255,0.14)]",
                    styles.composeGrams,
                  )}
                >
                  <span className="sr-only">{`${item.name} miktarı (${portion.unit})`}</span>
                  <input
                    id={inputId}
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={text}
                    onChange={(event) => onPortionText(item.key, event.target.value)}
                    aria-invalid={portion.count <= 0 || undefined}
                    className="w-[34px] min-w-0 bg-transparent text-right text-lm-input font-semibold text-lm-ink outline-none focus-visible:outline-none"
                  />
                  <span className="flex-none text-lm-caption font-medium text-lm-ink2">{portion.unit}</span>
                </label>
              ) : item.per100 ? (
                <label
                  htmlFor={inputId}
                  className={cn(
                    "flex h-[42px] w-[86px] items-center gap-[3px] rounded-[12px] border border-[var(--line)] bg-[var(--tint)] px-[10px] transition-[border-color,box-shadow] duration-200 focus-within:border-[var(--pri)] focus-within:shadow-[0_0_0_3px_rgba(109,74,255,0.14)]",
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
                className={cn("-mr-[10px] grid h-11 w-11 place-items-center rounded-full text-lm-ink2", styles.composeRemove)}
              >
                <SolarIcon name="close" size={16} />
              </button>
              {item.fat && onFatLevel ? <FatLevelRow item={item} onChange={(level) => onFatLevel(item.key, level)} /> : null}
              {duplicate && (onMerge || onKeepApart) ? (
                <div className={cn("flex flex-wrap items-center gap-x-1", styles.composeNote)}>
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

      {showAddMore ? (
        <button
          ref={addMoreRef}
          type="button"
          onClick={onAddMore}
          className="lm-btn2 glass-tint lm-hv mt-2 w-full gap-[6px] text-lm-pri-text"
        >
          <SolarIcon name="add" size={16} />
          {addMoreLabel}
        </button>
      ) : null}

      <Sheet open={altOpen} onClose={() => setAltOpen(false)} title="Bunu mu demek istedin?" elevated={elevated}>
        <ul className="m-0 flex list-none flex-col p-0">
          {(altItem?.alternatives ?? []).map((option, index) => {
            const on = altItem !== null && option.id === altItem.referenceId;
            return (
              <li key={option.id} className={cn(index > 0 && "border-t border-[var(--line)]")}>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    if (altItem) onAlternative(altItem.key, option);
                    setAltOpen(false);
                  }}
                  className="lm-press flex min-h-14 w-full items-center gap-3 py-2 text-left text-lm-ink"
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
