"use client";

import { SolarIcon } from "@/components/icons/solar";
import { Chip, SectionCaption } from "@/components/ui/glass";
import {
  formatPortionCount,
  PORTION_COUNT_STEPS,
  quickPortions,
  type ComposeItem,
  type QuickPortion,
} from "@/lib/features/nutrition/meal-compose";
import { formatInteger } from "@/lib/features/nutrition/view-model";
import type { FoodSearchResult } from "@/lib/nutrition-reference/food-search";
import { cn } from "@/lib/utils";
import { FoodName, StepError } from "./MealAddSteps";
import styles from "./nutrition.module.css";

// Kutunun arama sonuçları (öğün ekle ve tarif malzemesi): kütüphane ve genel besinler, eklenen sonucun altında hızlı
// miktar çipleri. AI çağırmaz; "Lumi ile ekle" yazılanı ayrıştırmayı önerir.

// 40 px görünen yuvarlak düğmenin vuruş alanı 44 px'e uzar (satır yüksekliği ve hizası değişmez; DESIGN_SYSTEM ≥44 px).
export const HIT_44 = "relative before:absolute before:-inset-[2px] before:content-['']";

export function addedItem(sources: Record<string, string>, items: readonly ComposeItem[], sourceId: string) {
  const key = sources[sourceId];
  return key ? (items.find((item) => item.key === key) ?? null) : null;
}

export function isAdded(sources: Record<string, string>, items: readonly ComposeItem[], sourceId: string) {
  return addedItem(sources, items, sourceId) !== null;
}

/** Hızlı porsiyon çipinin metni: sabit miktar "150 g", porsiyon "1 bardak · 158 g". */
function portionLabel(portion: QuickPortion, unit: string) {
  return portion.label === `${portion.grams} ${unit}` ? portion.label : `${portion.label} · ${formatInteger(portion.grams)} ${unit}`;
}

type AmountChipsProps = {
  name: string;
  item: ComposeItem;
  /** Gramlı kalemin çipi: kalemin gramını yazar. */
  onGrams: (key: string, grams: number) => void;
  /** Kendi birimli tarif kaleminin çipi (½, 1, 1½, 2 kepçe): porsiyon sayısını yazar. */
  onCount?: (key: string, count: number) => void;
};

/** Eklenen kalemin hızlı miktar çipleri (tek dokunuş): gram ya da tarifin kendi birimi. Çip yoksa hiçbir şey çizmez. */
export function AmountChips({ name, item, onGrams, onCount }: AmountChipsProps) {
  const portion = item.portion;
  if (portion && onCount) {
    return (
      <div role="group" aria-label={`${name} miktarı`} className="mt-1 flex gap-[6px] overflow-x-auto pb-[6px] [scrollbar-width:none]">
        {PORTION_COUNT_STEPS.map((count) => (
          <Chip key={count} selected={Math.abs(portion.count - count) < 0.01} onClick={() => onCount(item.key, count)} className="flex-none">
            {`${formatPortionCount(count)} ${portion.unit}`}
          </Chip>
        ))}
      </div>
    );
  }
  const portions = quickPortions(item);
  if (portions.length === 0) return null;
  return (
    // Eklenince miktar burada tek dokunuşla seçilir (varsayılan 100 g ya da kütüphane porsiyonu); gram taslakta da yazılır.
    <div role="group" aria-label={`${name} miktarı`} className="mt-1 flex gap-[6px] overflow-x-auto pb-[6px] [scrollbar-width:none]">
      {portions.map((portion) => (
        <Chip
          key={`${portion.label}-${portion.grams}`}
          selected={item.grams !== null && Math.abs(item.grams - portion.grams) < 0.5}
          onClick={() => onGrams(item.key, portion.grams)}
          className="flex-none"
        >
          {portionLabel(portion, item.unit)}
        </Chip>
      ))}
    </div>
  );
}

type SearchResultsProps = {
  query: string;
  result: FoodSearchResult | null;
  loading: boolean;
  error: string;
  sources: Record<string, string>;
  items: readonly ComposeItem[];
  onParse: () => void;
  /** "Lumi ile ekle" (öğün) ya da "Lumi ile ayrıştır" (tarif malzemeleri). */
  parseLabel?: string;
  onToggleLibrary: (hit: FoodSearchResult["library"][number]) => void;
  onToggleReference: (hit: FoodSearchResult["reference"][number]) => void;
  /** Eklenen kalemin hızlı porsiyon çipi: kalemin gramını yazar. */
  onPortion: (key: string, grams: number) => void;
  /** Kütüphanedeki tarif kendi birimiyle eklendiyse porsiyon sayısı çipi. */
  onCount?: (key: string, count: number) => void;
  /** Verilmezse "Barkodu okut" gösterilmez. */
  onBarcode?: () => void;
  /** Kütüphane bölümünün başlığı ("Kütüphanen"). */
  libraryTitle?: string;
};

export function SearchResults({
  query,
  result,
  loading,
  error,
  sources,
  items,
  onParse,
  parseLabel = "Lumi ile ekle",
  onToggleLibrary,
  onToggleReference,
  onPortion,
  onCount,
  onBarcode,
  libraryTitle = "Kütüphanen",
}: SearchResultsProps) {
  const empty = result !== null && result.library.length === 0 && result.reference.length === 0;

  return (
    <div className="flex flex-col gap-2" aria-busy={loading || undefined}>
      <button
        type="button"
        onClick={onParse}
        className="lm-press flex min-h-[52px] w-full items-center gap-[10px] rounded-[14px] bg-lm-pri-soft px-[14px] py-2 text-left text-lm-ink"
      >
        <SolarIcon name="stars" variant="duotone" size={20} className="flex-none text-lm-pri-text" />
        <span className="min-w-0 flex-1 text-lm-body font-semibold">{parseLabel}</span>
        <SolarIcon name="alt-arrow-right" size={16} className="flex-none text-lm-pri-text" />
      </button>

      {loading && !result ? (
        <div aria-hidden="true" className="flex flex-col gap-[6px]">
          {[0, 1, 2].map((index) => (
            <span key={index} className={cn(styles.shimmer, "h-[52px] rounded-[12px]")} style={{ animationDelay: `${index * 100}ms` }} />
          ))}
        </div>
      ) : null}
      {error ? <StepError>{error}</StepError> : null}

      {result && result.library.length > 0 ? (
        <section aria-label={libraryTitle}>
          <SectionCaption className="mb-2 mt-2">{libraryTitle}</SectionCaption>
          <ul className="m-0 flex list-none flex-col p-0">
            {result.library.map((hit) => (
              <ResultRow
                key={hit.id}
                name={hit.name}
                sub={hit.serving_description ?? (hit.serving_grams ? `${formatInteger(hit.serving_grams)} g` : "1 porsiyon")}
                kcal={hit.kcal}
                item={addedItem(sources, items, `lib:${hit.id}`)}
                onToggle={() => onToggleLibrary(hit)}
                onPortion={onPortion}
                onCount={onCount}
              />
            ))}
          </ul>
        </section>
      ) : null}

      {result && result.reference.length > 0 ? (
        <section aria-label="Genel besinler">
          <div className="mb-2 mt-2 flex items-baseline justify-between gap-3">
            <SectionCaption>Genel besinler</SectionCaption>
            <span className="lm-mut text-lm-footnote font-medium">100 g için</span>
          </div>
          <ul className="m-0 flex list-none flex-col p-0">
            {result.reference.map((hit) => (
              <ResultRow
                key={hit.id}
                name={hit.name}
                sub=""
                kcal={hit.per100.kcal}
                item={addedItem(sources, items, `ref:${hit.id}`)}
                onToggle={() => onToggleReference(hit)}
                onPortion={onPortion}
              />
            ))}
          </ul>
        </section>
      ) : null}

      {empty ? <p className="mx-1 py-1 text-lm-footnote text-lm-ink2">{`“${query}” listede yok.`}</p> : null}

      {onBarcode ? (
        <button
          type="button"
          onClick={onBarcode}
          className="glass-tint lm-press lm-hv mt-1 flex min-h-[52px] w-full items-center gap-[10px] rounded-[14px] px-[14px] py-2 text-left text-lm-ink"
        >
          <SolarIcon name="barcode" size={20} className="flex-none text-lm-ink2" />
          <span className="min-w-0 flex-1 text-lm-body font-medium">Barkodu okut</span>
        </button>
      ) : null}
    </div>
  );
}

type ResultRowProps = {
  name: string;
  sub: string;
  kcal: number;
  /** Bu sonuçtan taslağa eklenen kalem (yoksa null): eklendiyse altında hızlı porsiyon çipleri çıkar. */
  item: ComposeItem | null;
  onToggle: () => void;
  onPortion: (key: string, grams: number) => void;
  onCount?: (key: string, count: number) => void;
};

function ResultRow({ name, sub, kcal, item, onToggle, onPortion, onCount }: ResultRowProps) {
  const added = item !== null;
  return (
    <li className="py-[6px] [&:not(:first-child)]:border-t [&:not(:first-child)]:border-[var(--line)]">
      <div className="flex min-h-11 items-center gap-[10px]">
        <span className="min-w-0 flex-1">
          <span className="block text-lm-body font-medium [overflow-wrap:anywhere]">
            <FoodName name={name} />
          </span>
          {sub ? <span className="lm-mut block text-lm-caption">{sub}</span> : null}
        </span>
        <span className="flex-none text-right">
          <span className="block text-lm-body font-semibold">{formatInteger(kcal)}</span>
          <span className="lm-mut block text-lm-caption font-medium">kcal</span>
        </span>
        <button
          type="button"
          onClick={onToggle}
          aria-pressed={added}
          aria-label={added ? `${name} eklendi, çıkar` : `${name} ekle`}
          className={cn(
            HIT_44,
            "lm-press grid h-10 w-10 flex-none place-items-center rounded-full",
            // Eklendi: yumuşak yeşil zeminde koyu yeşil tik (beyaz tik --ok üstünde 3:1'in altında kalıyordu; iki temada da okunur).
            added ? "bg-lm-ok-soft text-lm-ok-text" : "bg-lm-pri-soft text-lm-pri-text",
          )}
        >
          <SolarIcon name={added ? "check" : "add"} size={18} />
        </button>
      </div>
      {item ? <AmountChips name={name} item={item} onGrams={onPortion} onCount={onCount} /> : null}
    </li>
  );
}
