"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { OnlineRequiredNote } from "@/components/offline/PendingMark";
import { Button, Chip, LiquidTube, SectionCaption, Sheet, TextField } from "@/components/ui/glass";
import type { ReferenceOption } from "@/lib/ai/nutrition/grounding";
import { MAX_MEAL_TEXT_LENGTH } from "@/lib/ai/nutrition/limits";
import { fitTextareaFallback } from "@/lib/field-sizing";
import {
  composeTotals,
  fromLibraryHit,
  fromParsedItem,
  fromReferenceHit,
  looksLikeMealSentence,
  parseGrams,
  withAlternative,
  type ComposeItem,
} from "@/lib/features/nutrition/meal-compose";
import {
  fatShareOfKcal,
  fromQuickFat,
  fromRecipeIngredient,
  isAddedFatIngredient,
  parseServings,
  parseTotalGrams,
  QUICK_FATS,
  RECIPE_UNITS,
  recipePortion,
  toRecipeIngredients,
  validateRecipe,
  type RecipeRecord,
  type RecipeSnapshot,
} from "@/lib/features/nutrition/recipes";
import { requestMealParse } from "@/lib/features/nutrition/services/parse";
import { deleteRecipe, fetchRecipeIngredients, saveRecipe } from "@/lib/features/nutrition/services/recipes";
import { requestFoodSearch } from "@/lib/features/nutrition/services/search";
import { formatInteger } from "@/lib/features/nutrition/view-model";
import type { FoodSearchResult } from "@/lib/nutrition-reference/food-search";
import { useCanWriteOnline } from "@/lib/offline/use-offline";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { AnalyzingCard } from "./CameraAnalyzing";
import { HIT_44, SearchResults } from "./FoodSearchResults";
import { MacroSplitTube } from "./MacroSplitTube";
import { LumiNote, StepError } from "./MealAddSteps";
import { MealComposeList } from "./MealComposeList";
import { scrollWithinSheet } from "./sheet-scroll";

type RecipeSheetProps = {
  open: boolean;
  /** Düzenlenen tarif; null ise yeni tarif. */
  recipe: RecipeRecord | null;
  /** Lumi ayrıştırmasının gün bağlamı (seçili gün). */
  dayKey: string;
  onClose: () => void;
  onSaved: (recipe: RecipeRecord, created: boolean) => void;
  /** Silindi: sayfa listeden çıkarır ve "Geri al"lı toast gösterir (anlık görüntü aynı değerlerle yeniden yazılır). */
  onDeleted: (recipe: RecipeRecord, snapshot: RecipeSnapshot) => void;
};

type SearchState =
  | { status: "idle" }
  | { status: "loading"; query: string }
  | { status: "ready"; query: string; result: FoodSearchResult }
  | { status: "error"; query: string; error: string };

type FieldError = { field: "name" | "ingredients" | "servings" | "total" | "save"; text: string };

const SEARCH_DELAY_MS = 250;
const EXAMPLE = "500 g kuru fasulye, 2 soğan, 1 yemek kaşığı salça, 4 yemek kaşığı zeytinyağı";
// Lumi metni öğün gibi ayrıştırır; malzemelerin pişmemiş tartıldığını bilmesi için metnin başına eklenir (ayrı istem ya
// da ek AI çağrısı yok).
const PARSE_PREFIX = "Tencere yemeğinin pişmemiş malzemeleri: ";
const PARSE_STEPS = ["Lumi malzemelere bakıyor…", "Malzemeler ayrılıyor…", "Kaloriler hesaplanıyor…"];

// Ev yemeği tarifi (tencere): ad, malzemeler (arama ya da Lumi ile ayrıştırma; yağ ayrı ve görünür), verim (porsiyon
// sayısı ve birimi, isteğe bağlı pişmiş ağırlık). Porsiyon değeri canlı önizlenir; kayıt save_recipe ile yapılır ve
// değeri veritabanı malzemelerden hesaplar. Düzenleme geçmiş öğün kayıtlarını değiştirmez.
export function RecipeSheet({ open, recipe, dayKey, onClose, onSaved, onDeleted }: RecipeSheetProps) {
  const canWrite = useCanWriteOnline();
  const [name, setName] = useState("");
  const [items, setItems] = useState<ComposeItem[]>([]);
  const [gramsText, setGramsText] = useState<Record<string, string>>({});
  const [sources, setSources] = useState<Record<string, string>>({});
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState<SearchState>({ status: "idle" });
  const [parsing, setParsing] = useState<string | null>(null);
  const [parseError, setParseError] = useState("");
  const [notes, setNotes] = useState<string | null>(null);
  const [servingsText, setServingsText] = useState("");
  const [unit, setUnit] = useState<string>(RECIPE_UNITS[0]);
  const [totalText, setTotalText] = useState("");
  // "Yağ koymadım": yağ uyarısı kapanır (tarif yağsız kaydedilir).
  const [noFat, setNoFat] = useState(false);
  const [error, setError] = useState<FieldError | null>(null);
  const [invalidKey, setInvalidKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [loading, setLoading] = useState(false);
  // Silmenin "Geri al"ı kayıtlı hâli yazar (düzenlenmiş ama kaydedilmemiş hâli değil).
  const [savedItems, setSavedItems] = useState<ComposeItem[]>([]);
  const keyRef = useRef(0);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const parseAbortRef = useRef<AbortController | null>(null);
  const servingsId = useId();
  const totalId = useId();
  const yieldHeadingId = useId();
  const nextKey = () => `r${(keyRef.current += 1)}`;

  const setInputNode = useCallback((node: HTMLTextAreaElement | null) => {
    inputRef.current = node;
    if (node) fitTextareaFallback(node);
  }, []);

  // Her açılışta alanlar tariften (ya da boş) kurulur; düzenlemede malzemeler ayrıca okunur.
  const [seen, setSeen] = useState({ open, recipe });
  if (seen.open !== open || seen.recipe !== recipe) {
    setSeen({ open, recipe });
    if (open) {
      setName(recipe?.name ?? "");
      setItems([]);
      setSavedItems([]);
      setGramsText({});
      setSources({});
      setQuery("");
      setSearch({ status: "idle" });
      setParsing(null);
      setParseError("");
      setNotes(null);
      setServingsText(recipe?.servings ? recipe.servings.toLocaleString("tr-TR") : "");
      setUnit(recipe?.unit ?? RECIPE_UNITS[0]);
      setTotalText(recipe?.totalGrams ? String(Math.round(recipe.totalGrams)) : "");
      setNoFat(false);
      setError(null);
      setInvalidKey(null);
      setSaving(false);
      setDeleting(false);
      setLoading(recipe !== null);
    }
  }

  useEffect(() => {
    if (!open || !recipe) return;
    let cancelled = false;
    void fetchRecipeIngredients(createClient(), recipe.id).then((result) => {
      if (cancelled) return;
      setLoading(false);
      if (result.status !== "ready") {
        setError({ field: "save", text: result.status === "error" ? result.error : "Tarifin malzemeleri alınamadı." });
        return;
      }
      const loaded = result.data.map((row) => fromRecipeIngredient(row, `r${(keyRef.current += 1)}`));
      setItems(loaded);
      setSavedItems(loaded);
      // Kayıtlı tarifte yağ yoksa kullanıcı yağsız kaydetmiştir: uyarı yeniden çıkmaz.
      setNoFat(!loaded.some(isAddedFatIngredient));
    });
    return () => {
      cancelled = true;
    };
  }, [open, recipe]);

  useEffect(() => {
    if (!open) parseAbortRef.current?.abort();
  }, [open]);

  const trimmed = query.trim();
  const thinking = parsing !== null;
  const mode: "home" | "sentence" | "search" = !trimmed || thinking ? "home" : looksLikeMealSentence(trimmed) ? "sentence" : "search";

  useLayoutEffect(() => {
    if (inputRef.current) fitTextareaFallback(inputRef.current);
  }, [query, thinking]);

  // Malzeme araması: tarif modunda referansta çiğ hâl öne gelir (malzeme pişmeden tartılır).
  useEffect(() => {
    if (mode !== "search" || trimmed.length < 2) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setSearch({ status: "loading", query: trimmed });
      requestFoodSearch(trimmed, controller.signal, { preferRaw: true })
        .then((result) =>
          setSearch(result.ok ? { status: "ready", query: trimmed, result: result.data } : { status: "error", query: trimmed, error: result.error }),
        )
        .catch(() => {
          // Yeni yazı ya da kapanış iptal etti.
        });
    }, SEARCH_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [mode, trimmed]);

  const clearError = () => {
    setError(null);
    setInvalidKey(null);
  };

  const appendItems = (next: ComposeItem[], sourceId?: string) => {
    setItems((current) => [...current, ...next]);
    if (sourceId && next[0]) setSources((current) => ({ ...current, [sourceId]: next[0].key }));
    clearError();
  };

  const removeItem = (key: string) => {
    setItems((current) => current.filter((item) => item.key !== key));
    setGramsText((current) => Object.fromEntries(Object.entries(current).filter(([itemKey]) => itemKey !== key)));
    setSources((current) => Object.fromEntries(Object.entries(current).filter(([, value]) => value !== key)));
    setInvalidKey((current) => (current === key ? null : current));
  };

  const toggleSource = (sourceId: string, create: () => ComposeItem) => {
    const existing = sources[sourceId];
    if (existing && items.some((item) => item.key === existing)) {
      removeItem(existing);
      return;
    }
    appendItems([create()], sourceId);
  };

  const setGrams = (key: string, text: string) => {
    setGramsText((current) => ({ ...current, [key]: text }));
    const grams = parseGrams(text);
    setItems((current) => current.map((item) => (item.key === key ? { ...item, grams, gramsEstimated: false } : item)));
    clearError();
  };

  const chooseAlternative = (key: string, option: ReferenceOption) =>
    setItems((current) => current.map((item) => (item.key === key ? withAlternative(item, option) : item)));

  // Yalnız panelin kayan gövdesi kayar (scrollIntoView sabit başlıklı paneli de kaydırıp başlığı itebiliyordu).
  const focusInput = () =>
    window.requestAnimationFrame(() => {
      const area = inputRef.current;
      if (!area) return;
      area.focus({ preventScroll: true });
      scrollWithinSheet(area, "center");
    });

  // Lumi ile ayrıştırma (günlük AI hakkından düşer): yalnız kullanıcı isteyince. Kalemler malzeme olur; yağ sorusu ve
  // öğün tarifte anlamsızdır (yağ ayrı malzemedir).
  const parseText = async (text: string) => {
    const clean = text.trim().slice(0, MAX_MEAL_TEXT_LENGTH - PARSE_PREFIX.length);
    if (!clean) return;
    parseAbortRef.current?.abort();
    const controller = new AbortController();
    parseAbortRef.current = controller;
    setParsing(clean);
    setParseError("");
    try {
      const result = await requestMealParse(`${PARSE_PREFIX}${clean}`, dayKey, controller.signal);
      if (controller.signal.aborted) return;
      setParsing(null);
      if (!result.ok || result.data.items.length === 0) {
        setParseError(result.ok ? result.data.notes || "Malzeme bulamadım. Biraz daha açık yazar mısın?" : result.error);
        return;
      }
      appendItems(result.data.items.map((item) => ({ ...fromParsedItem(item, nextKey()), meal: null, fat: null })));
      setNotes(result.data.notes);
      setQuery("");
    } catch {
      // Panel kapandı ya da yeni ayrıştırma başladı.
    }
  };

  const cancelParse = () => {
    parseAbortRef.current?.abort();
    parseAbortRef.current = null;
    setParsing(null);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (!thinking && trimmed) void parseText(trimmed);
  };

  const recipeYield = (() => {
    const servings = parseServings(servingsText);
    const totalGrams = parseTotalGrams(totalText);
    return {
      servings: servings === null || Number.isNaN(servings) ? null : servings,
      unit,
      totalGrams: totalGrams === null || Number.isNaN(totalGrams) ? null : totalGrams,
    };
  })();
  const totals = composeTotals(items);
  const fatItems = items.filter(isAddedFatIngredient);
  const otherItems = items.filter((item) => !isAddedFatIngredient(item));
  const fatShare = fatShareOfKcal(items);
  const portion = recipePortion(items, { ...recipeYield, unit: recipeYield.servings !== null ? unit : null });
  const previewLabel =
    items.length === 0 || (recipeYield.servings === null && recipeYield.totalGrams === null)
      ? ""
      : recipeYield.servings !== null
        ? `1 ${unit} ≈ ${formatInteger(portion.values.kcal)} kcal${portion.grams ? ` · ${formatInteger(portion.grams)} g` : ""}`
        : `100 g ≈ ${formatInteger(portion.values.kcal)} kcal`;

  const save = async () => {
    if (saving) return;
    const validation = validateRecipe(name, items, { servingsText, unit, totalGramsText: totalText });
    if (!validation.ok) {
      setError({ field: validation.field, text: validation.error });
      setInvalidKey(validation.key ?? null);
      if (validation.field === "name") nameRef.current?.focus();
      return;
    }
    setSaving(true);
    clearError();
    const { name: cleanName, servings, unit: cleanUnit, totalGrams } = validation.value;
    const result = await saveRecipe(createClient(), {
      id: recipe?.id ?? null,
      name: cleanName,
      servings,
      unit: cleanUnit,
      totalGrams,
      ingredients: toRecipeIngredients(items),
    });
    setSaving(false);
    if (!result.ok) {
      setError({ field: "save", text: result.error });
      return;
    }
    onSaved(result.data, recipe === null);
  };

  const remove = async () => {
    if (!recipe || deleting) return;
    setDeleting(true);
    clearError();
    const snapshot: RecipeSnapshot = {
      name: recipe.name,
      servings: recipe.servings,
      unit: recipe.unit,
      totalGrams: recipe.totalGrams,
      ingredients: toRecipeIngredients(savedItems),
    };
    const result = await deleteRecipe(createClient(), recipe.id);
    setDeleting(false);
    if (!result.ok) {
      setError({ field: "save", text: result.error });
      return;
    }
    onDeleted(recipe, snapshot);
  };

  const errorFor = (field: FieldError["field"]) => (error?.field === field ? error.text : "");
  const searchReady = search.status === "ready" && search.query === trimmed ? search.result : null;
  const searchLoading =
    mode === "search" &&
    (search.status === "loading" || (search.status !== "ready" && trimmed.length >= 2) || (search.status === "ready" && search.query !== trimmed));

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={recipe ? "Tarifi düzenle" : "Yeni tarif"}
      description={recipe ? "Değişiklik geçmiş kayıtlarını değiştirmez." : undefined}
      size="lg"
    >
      <TextField
        ref={nameRef}
        label="Yemeğin adı"
        placeholder="Yemeğin adı (ör. Kuru fasulye)"
        value={name}
        maxLength={120}
        autoComplete="off"
        onChange={(event) => {
          setName(event.target.value);
          if (error?.field === "name") clearError();
        }}
        error={errorFor("name") || null}
      />

      <div className="mt-[18px] flex items-baseline justify-between gap-3">
        <SectionCaption>Malzemeler</SectionCaption>
        <span className="lm-mut text-lm-footnote font-medium">pişmeden önceki miktarlar</span>
      </div>

      {/* Malzeme kutusu: kısa yazı arar (çiğ hâl önde), cümleyi Lumi ayrıştırır. */}
      <div className="relative mt-2 flex items-start gap-2 rounded-[16px] border border-[var(--line)] bg-[var(--tint)] py-2 pl-[14px] pr-2 transition-[border-color,box-shadow] duration-200 focus-within:border-[var(--pri)] focus-within:shadow-[0_0_0_3px_rgba(109,74,255,0.14)]">
        <span aria-hidden="true" className={cn("grid h-10 flex-none place-items-center", thinking ? "text-lm-pri-text" : "text-lm-ink2")}>
          {thinking ? <SolarIcon name="stars" variant="duotone" size={20} /> : <SolarIcon name="magnifier" size={20} />}
        </span>
        <label className="min-w-0 flex-1 py-[9px]">
          <span className="sr-only">Malzeme ara ya da yaz</span>
          <textarea
            ref={setInputNode}
            rows={1}
            value={query}
            maxLength={MAX_MEAL_TEXT_LENGTH - PARSE_PREFIX.length}
            enterKeyHint="send"
            autoComplete="off"
            placeholder="Malzeme ara ya da yaz"
            readOnly={thinking}
            onChange={(event) => {
              setQuery(event.target.value);
              setParseError("");
            }}
            onKeyDown={handleKeyDown}
            className={cn(
              "block max-h-[110px] min-h-[1lh] w-full resize-none overflow-y-auto bg-transparent text-lm-input outline-none [field-sizing:content] placeholder:text-lm-ink2 focus-visible:outline-none",
              thinking ? "text-lm-ink2" : "text-lm-ink",
            )}
          />
        </label>
        {query && !thinking ? (
          <button
            type="button"
            aria-label="Yazdığını temizle"
            onClick={() => {
              setQuery("");
              setParseError("");
              inputRef.current?.focus();
            }}
            className={cn(HIT_44, "grid h-10 w-10 flex-none place-items-center rounded-full text-lm-ink2")}
          >
            <SolarIcon name="close" size={18} />
          </button>
        ) : null}
      </div>
      {parseError ? <StepError>{parseError}</StepError> : null}

      <div className="mt-3">
        {mode === "sentence" ? (
          <Button fullWidth onClick={() => void parseText(trimmed)} disabled={!canWrite}>
            <SolarIcon name="stars" variant="duotone" size={20} />
            Lumi ile ayrıştır
          </Button>
        ) : null}

        {mode === "search" ? (
          <SearchResults
            query={trimmed}
            result={searchReady}
            loading={searchLoading}
            error={search.status === "error" && search.query === trimmed ? search.error : ""}
            sources={sources}
            items={items}
            parseLabel="Lumi ile ayrıştır"
            onParse={() => void parseText(trimmed)}
            onToggleLibrary={(hit) => toggleSource(`lib:${hit.id}`, () => fromLibraryHit(hit, nextKey()))}
            onToggleReference={(hit) => toggleSource(`ref:${hit.id}`, () => fromReferenceHit(hit, nextKey()))}
            onPortion={(key, grams) => setGrams(key, String(grams))}
          />
        ) : null}

        {thinking ? <AnalyzingCard tone="light" steps={PARSE_STEPS} detail={null} onCancel={cancelParse} /> : null}

        {mode === "home" && !thinking && items.length === 0 && !loading ? (
          <button
            type="button"
            onClick={() => {
              setQuery(EXAMPLE);
              window.requestAnimationFrame(() => inputRef.current?.focus());
            }}
            className="glass-tint lm-press lm-hv flex min-h-12 w-full items-center gap-[10px] rounded-[14px] px-[14px] py-[10px] text-left text-lm-footnote font-medium text-lm-ink2"
          >
            <SolarIcon name="stars" variant="duotone" size={20} className="flex-none text-lm-pri-text" />
            <span className="flex-1">
              Örnek: <span className="text-lm-ink">{`“${EXAMPLE}”`}</span>
            </span>
          </button>
        ) : null}
        {loading ? <p className="lm-mut mx-1 text-lm-footnote">Malzemeler yükleniyor…</p> : null}
      </div>

      {otherItems.length > 0 ? (
        <div className="mt-2">
          <MealComposeList
            items={otherItems}
            gramsText={gramsText}
            invalidKey={invalidKey}
            onGrams={setGrams}
            onRemove={removeItem}
            onAlternative={chooseAlternative}
            onAddMore={focusInput}
            addMoreLabel="Malzeme ekle"
          />
          {notes ? <LumiNote text={notes} /> : null}
        </div>
      ) : null}
      {errorFor("ingredients") ? <StepError>{errorFor("ingredients")}</StepError> : null}

      {/* Yağ: kalorinin en belirsiz ve en büyük payı. Ayrı malzeme olarak görünür; eksikse tek dokunuşla eklenir. */}
      {!loading ? (
        <section aria-labelledby={`${yieldHeadingId}-fat`} className="mt-[18px]">
          <div className="flex items-baseline justify-between gap-3">
            <SectionCaption id={`${yieldHeadingId}-fat`}>Yağ</SectionCaption>
            {fatItems.length > 0 && totals.kcal > 0 ? (
              <span className="lm-mut text-lm-footnote font-medium">{`kalorideki payı %${Math.round(fatShare * 100)}`}</span>
            ) : null}
          </div>
          {fatItems.length > 0 ? (
            <>
              {/* Yağın tencerenin kalorisindeki payı: amber (yağ) sıvılı yatay cam tüp. */}
              <LiquidTube value={fatShare * 100} tone="warn" orientation="horizontal" className="mt-2 h-[10px] w-full" />
              <div className="mt-1">
                <MealComposeList
                  items={fatItems}
                  gramsText={gramsText}
                  invalidKey={invalidKey}
                  onGrams={setGrams}
                  onRemove={removeItem}
                  onAlternative={chooseAlternative}
                  onAddMore={focusInput}
                  showAddMore={false}
                />
              </div>
            </>
          ) : noFat ? (
            <p className="mt-1 flex items-center gap-2 text-lm-footnote text-lm-ink2">
              <span className="flex-1">Yağ koymadım.</span>
              <button type="button" className="lm-link -mr-[6px]" onClick={() => setNoFat(false)}>
                Yağ ekle
              </button>
            </p>
          ) : (
            <>
              <p className="mt-1 text-lm-footnote text-lm-ink2">Tencereye giren yağı ekle; kalorinin büyük kısmı ondan gelir.</p>
              <div role="group" aria-label="Yağ ekle" className="mt-2 flex flex-wrap items-center gap-[6px]">
                {QUICK_FATS.map((fat) => (
                  <Chip key={fat.referenceId} onClick={() => appendItems([fromQuickFat(fat, nextKey())])} className="flex items-center gap-1">
                    <SolarIcon name="add" size={16} className="text-lm-pri-text" />
                    {fat.name}
                  </Chip>
                ))}
                <button type="button" className="lm-link" onClick={() => setNoFat(true)}>
                  Yağ koymadım
                </button>
              </div>
            </>
          )}
        </section>
      ) : null}

      {/* Verim: porsiyon sayısı (kendi birimiyle) ve/veya pişmiş ağırlık. */}
      <section aria-labelledby={yieldHeadingId} className="mt-[18px]">
        <SectionCaption id={yieldHeadingId}>Ne kadar çıktı?</SectionCaption>
        <div className="mt-2 flex items-center gap-2">
          <label
            htmlFor={servingsId}
            className={cn(
              "flex h-11 w-[72px] flex-none items-center rounded-[12px] border bg-[var(--tint)] px-3 transition-[border-color,box-shadow] duration-200 focus-within:border-[var(--pri)] focus-within:shadow-[0_0_0_3px_rgba(109,74,255,0.14)]",
              errorFor("servings") ? "border-[var(--rose)]" : "border-[var(--line)]",
            )}
          >
            <span className="sr-only">Kaç porsiyon</span>
            <input
              id={servingsId}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              placeholder="6"
              value={servingsText}
              onChange={(event) => {
                setServingsText(event.target.value);
                if (error?.field === "servings") clearError();
              }}
              className="w-full min-w-0 bg-transparent text-center text-lm-input font-semibold text-lm-ink outline-none placeholder:font-medium placeholder:text-lm-ink2 focus-visible:outline-none"
            />
          </label>
          <div role="group" aria-label="Porsiyon birimi" className="-mr-[18px] flex min-w-0 flex-1 gap-[6px] overflow-x-auto pr-[18px] [scrollbar-width:none]">
            {RECIPE_UNITS.map((option) => (
              <Chip key={option} selected={unit === option} onClick={() => setUnit(option)} className="flex-none">
                {option}
              </Chip>
            ))}
          </div>
        </div>
        <label
          htmlFor={totalId}
          className={cn(
            "mt-2 flex h-11 items-center gap-2 rounded-[12px] border bg-[var(--tint)] px-3 transition-[border-color,box-shadow] duration-200 focus-within:border-[var(--pri)] focus-within:shadow-[0_0_0_3px_rgba(109,74,255,0.14)]",
            errorFor("total") ? "border-[var(--rose)]" : "border-[var(--line)]",
          )}
        >
          <span className="flex-none text-lm-footnote font-medium text-lm-ink2">Pişmiş ağırlık</span>
          <input
            id={totalId}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            placeholder="isteğe bağlı"
            value={totalText}
            onChange={(event) => {
              setTotalText(event.target.value);
              if (error?.field === "total") clearError();
            }}
            className="min-w-0 flex-1 bg-transparent text-right text-lm-input font-semibold text-lm-ink outline-none placeholder:font-medium placeholder:text-lm-ink2 focus-visible:outline-none"
          />
          <span className="flex-none text-lm-caption font-medium text-lm-ink2">g</span>
        </label>
        {errorFor("servings") || errorFor("total") ? <StepError>{errorFor("servings") || errorFor("total")}</StepError> : null}
        {previewLabel ? (
          <p className="mt-2 text-lm-body font-semibold" aria-live="polite">
            {previewLabel}
          </p>
        ) : null}
      </section>

      {items.length > 0 ? (
        <div className="mt-[18px]">
          <div className="mb-2 flex items-baseline justify-between gap-3">
            <SectionCaption>Tencerenin tamamı</SectionCaption>
            <span className="whitespace-nowrap text-lm-footnote font-semibold">{`${formatInteger(totals.kcal)} kcal`}</span>
          </div>
          <MacroSplitTube protein={totals.protein_g} carbs={totals.carbs_g} fat={totals.fat_g} />
        </div>
      ) : null}

      {/* Kaydet formun sonundadır (yapışık değil): verim son adımdır, uzun form panelin alt payında kaymasın. Silme en
          altta, yıkıcı tonda. */}
      <div className="mt-5">
        {errorFor("save") ? <StepError>{errorFor("save")}</StepError> : null}
        {!canWrite ? <OnlineRequiredNote className="mb-2" text="Tarifi kaydetmek için internet gerekli" /> : null}
        <Button fullWidth onClick={() => void save()} loading={saving} disabled={!canWrite || thinking || loading || deleting}>
          {recipe ? "Değişiklikleri kaydet" : "Tarifi kaydet"}
        </Button>
        {recipe ? (
          <Button variant="ghost" fullWidth className="mt-2 gap-[6px] text-lm-rose-text" onClick={() => void remove()} loading={deleting} disabled={!canWrite || saving}>
            <SolarIcon name="trash-bin-minimalistic" size={18} />
            Tarifi sil
          </Button>
        ) : null}
      </div>
    </Sheet>
  );
}
