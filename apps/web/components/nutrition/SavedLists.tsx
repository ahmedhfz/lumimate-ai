"use client";

import { useId, useState } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { Button, SectionCaption } from "@/components/ui/glass";
import type { ComposeItem } from "@/lib/features/nutrition/meal-compose";
import { recipeServingLabel, type RecipeRecord } from "@/lib/features/nutrition/recipes";
import { formatInteger } from "@/lib/features/nutrition/view-model";
import { addedItem, AmountChips } from "./FoodSearchResults";

// "Öğün ekle" panelinin kayıtlı listeleri: ev yemeği tarifleri (kendi birimiyle tek dokunuş). Kayıt AI çağırmaz.

const VISIBLE_ROWS = 5;

type RecipesSectionProps = {
  recipes: readonly RecipeRecord[];
  sources: Record<string, string>;
  items: readonly ComposeItem[];
  /** Dokunuş tarifi taslağa ekler (1 porsiyon) ya da eklendiyse çıkarır. */
  onToggle: (recipe: RecipeRecord) => void;
  onGrams: (key: string, grams: number) => void;
  onCount: (key: string, count: number) => void;
  onEdit: (recipe: RecipeRecord) => void;
  onCreate: () => void;
};

/**
 * "Tariflerin": satır tarifi kendi birimiyle ekler ("1 kepçe"); eklenince altında ½ · 1 · 1½ · 2 çipleri çıkar.
 * "Düzenle" kipinde satır tarif panelini açar. Tarif yoksa tek satırlık "Tarif oluştur" kartı görünür.
 */
export function RecipesSection({ recipes, sources, items, onToggle, onGrams, onCount, onEdit, onCreate }: RecipesSectionProps) {
  const headingId = useId();
  const [editing, setEditing] = useState(false);
  const [showAll, setShowAll] = useState(false);

  if (recipes.length === 0) {
    return (
      <button
        type="button"
        onClick={onCreate}
        className="glass-tint lm-press lm-hv mt-[18px] flex min-h-[56px] w-full items-center gap-3 rounded-[14px] px-[14px] py-[10px] text-left text-lm-ink"
      >
        <SolarIcon name="chef-hat-minimalistic" variant="duotone" size={22} className="flex-none text-lm-pri-text" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-lm-body font-medium">Ev yemeği tarifi oluştur</span>
          <span className="lm-mut text-lm-caption">Malzemeleri bir kez gir, sonra porsiyonla ekle</span>
        </span>
        <SolarIcon name="alt-arrow-right" size={16} className="flex-none text-lm-ink2" />
      </button>
    );
  }

  const visible = showAll ? recipes : recipes.slice(0, VISIBLE_ROWS);

  return (
    <section aria-labelledby={headingId}>
      {/* Başlık satırı 44 px: "Düzenle"nin vuruş alanı listedeki ilk satırın üstüne taşmaz. */}
      <div className="mt-1 flex min-h-11 items-center justify-between gap-3">
        <SectionCaption id={headingId}>Tariflerin</SectionCaption>
        <button type="button" aria-describedby={headingId} onClick={() => setEditing((value) => !value)} className="lm-link -mr-[6px]">
          {editing ? "Bitti" : "Düzenle"}
        </button>
      </div>
      <ul aria-labelledby={headingId} className="m-0 flex list-none flex-col p-0">
        {visible.map((recipe) => {
          const item = addedItem(sources, items, `lib:${recipe.id}`);
          const added = item !== null;
          const label = `${recipeServingLabel(recipe)} · ${formatInteger(recipe.values.kcal)} kcal`;
          return (
            <li key={recipe.id} className="[&:not(:first-child)]:border-t [&:not(:first-child)]:border-[var(--line)]">
              <button
                type="button"
                aria-pressed={editing ? undefined : added}
                aria-label={editing ? `${recipe.name} tarifini düzenle` : `${recipe.name}, ${label}. ${added ? "Eklendi, çıkar" : "Ekle"}`}
                onClick={() => (editing ? onEdit(recipe) : onToggle(recipe))}
                className="lm-press flex min-h-[56px] w-full items-center gap-[10px] py-2 text-left text-lm-ink"
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-lm-body font-medium [overflow-wrap:anywhere]">{recipe.name}</span>
                  <span className="lm-mut truncate text-lm-caption">{label}</span>
                </span>
                <span aria-hidden="true" className="-mr-[6px] grid h-[34px] w-[34px] flex-none place-items-center rounded-full">
                  {editing ? (
                    <SolarIcon name="pen" size={20} className="text-lm-ink2" />
                  ) : added ? (
                    <SolarIcon name="check-circle" variant="bold" size={22} className="text-lm-ok-text" />
                  ) : (
                    <SolarIcon name="add-circle" size={22} className="text-lm-pri-text" />
                  )}
                </span>
              </button>
              {item && !editing ? <AmountChips name={recipe.name} item={item} onGrams={onGrams} onCount={onCount} /> : null}
            </li>
          );
        })}
      </ul>
      {recipes.length > VISIBLE_ROWS ? (
        <Button variant="ghost" className="mt-1" onClick={() => setShowAll((value) => !value)}>
          {showAll ? "Daha az göster" : `Tümünü göster (${recipes.length})`}
        </Button>
      ) : null}
      <button type="button" onClick={onCreate} className="lm-press flex min-h-11 w-full items-center gap-2 text-left text-lm-body font-medium text-lm-pri-text">
        <SolarIcon name="chef-hat-minimalistic" size={20} className="flex-none" />
        Yeni tarif
      </button>
    </section>
  );
}
