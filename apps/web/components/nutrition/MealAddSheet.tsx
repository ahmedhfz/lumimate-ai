"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { MutationResult, NutritionMeal } from "@lumimate/shared";
import { SolarIcon } from "@/components/icons/solar";
import { Button, IconButton, SectionCaption, Sheet } from "@/components/ui/glass";
import type { LabelParseResult } from "@/lib/ai/nutrition/label-parser";
import type { MealParseItem } from "@/lib/ai/nutrition/meal-parser";
import { MEAL_LABELS } from "@/lib/features/nutrition/labels";
import {
  isCorrectedItem,
  resolveLibraryFoodId,
  sumValidDrafts,
  toMealDraft,
  validateMealDraft,
  type MealDraft,
} from "@/lib/features/nutrition/meal-draft";
import { fetchLibraryFoods, type ConfirmedMealItem } from "@/lib/features/nutrition/services/client";
import { requestLabelParse, requestMealParse } from "@/lib/features/nutrition/services/parse";
import {
  addedMessage,
  describeAmount,
  formatMacroLine,
  confirmLabelFor,
  formatInteger,
  MEAL_TARGET_COPY,
  labelToDraftSource,
  planLabelAmount,
  type LabelAmountPlan,
  type LibraryFood,
} from "@/lib/features/nutrition/view-model";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { prepareLabelImage, type PreparedLabelImage } from "./label-image";
import { LabelAmountStep, LumiNote, ParsingStep, PhotoStep, StepError, TypeStep, VoiceStep } from "./MealAddSteps";
import { MealItemEditor, MealSlotPicker } from "./MealItemEditor";
import { STEP_ACTIONS_CLASS } from "./meal-visuals";

type Step = "choose" | "type" | "voice" | "photo" | "label" | "parsing" | "confirm";
type Source = "text" | "voice" | "label";

type ConfirmItem = {
  draft: MealDraft;
  original: Pick<MealParseItem, "meal" | "name" | "quantity" | "unit" | "grams" | "kcal" | "protein_g" | "carbs_g" | "fat_g" | "library_food_id">;
  saveToLibrary: boolean;
};

type FlowState = {
  step: Step;
  slot: NutritionMeal;
  slotExplicit: boolean;
  source: Source;
  text: string;
  error: string;
  voiceTitle: string;
  image: PreparedLabelImage | null;
  preparingImage: boolean;
  label: LabelParseResult | null;
  plan: LabelAmountPlan | null;
  amountText: string;
  items: ConfirmItem[];
  notes: string | null;
  expanded: string | null;
  itemErrors: Record<string, string>;
  saving: boolean;
};

type FoodsState = { status: "loading" | "ready" | "error"; list: LibraryFood[]; error: string };

export type MealAddRequest = { open: boolean; meal: NutritionMeal; explicit: boolean };

type MealAddSheetProps = {
  request: MealAddRequest;
  voiceAvailable: boolean;
  onClose: () => void;
  onSaveItems: (items: ConfirmedMealItem[], rawText: string) => Promise<MutationResult<{ libraryFailures: number }>>;
  onAddFood: (food: LibraryFood, meal: NutritionMeal) => Promise<MutationResult<void>>;
  /** Kayıt başarılı: sayfa paneli kapatır ve toast gösterir. */
  onDone: (message: string) => void;
};

/** Akışın başı. `text`: önceki açılışta yazılıp kaydedilmeyen metin ("Yaz" adımında geri gelir). */
function initialFlow(request: MealAddRequest, text = ""): FlowState {
  return {
    step: "choose",
    slot: request.meal,
    slotExplicit: request.explicit,
    source: "text",
    text,
    error: "",
    voiceTitle: "Dinliyorum…",
    image: null,
    preparingImage: false,
    label: null,
    plan: null,
    amountText: "",
    items: [],
    notes: null,
    expanded: null,
    itemErrors: {},
    saving: false,
  };
}

const visibleFoodsLimit = 5;

type Method = { key: "type" | "voice" | "photo"; title: string; sub: string; icon: "pen-new-square" | "microphone" | "camera" };

// Öğün ekle paneli (P2 sheet "meal", P3 p13): öğün seçimi → yöntem (Yaz / Sesle söyle / Etiket fotoğrafı / Kayıtlı
// öğünler) → Lumi ayrıştırır → onay. AI kayıt yapmaz; kalemler onay adımında düzeltilip "…e ekle" ile kaydedilir.
// Barkod ve tabak fotoğrafı backend'de olmadığı için yer almaz.
export function MealAddSheet({ request, voiceAvailable, onClose, onSaveItems, onAddFood, onDone }: MealAddSheetProps) {
  const [flow, setFlow] = useState<FlowState>(() => initialFlow(request));
  const [foods, setFoods] = useState<FoodsState>({ status: "loading", list: [], error: "" });
  const [showAllFoods, setShowAllFoods] = useState(false);
  const [addingFoodId, setAddingFoodId] = useState<string | null>(null);
  const [foodError, setFoodError] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  const patch = useCallback((next: Partial<FlowState>) => setFlow((current) => ({ ...current, ...next })), []);

  // Her açılışta akış baştan başlar (kapanırken son adım görünür kalır). Kaydedilmeden kapanan panelde yazılan ya da
  // söylenen metin korunur: yanlışlıkla kapatınca "Yaz" adımında aynen geri gelir (başarılı kayıtta temizlenir).
  const [seen, setSeen] = useState(request);
  if (seen !== request) {
    setSeen(request);
    if (request.open && !seen.open) {
      setFlow(initialFlow(request, flow.text));
      setShowAllFoods(false);
      setAddingFoodId(null);
      setFoodError("");
    }
  }

  const loadFoods = useCallback(async () => {
    setFoods((current) => ({ ...current, status: "loading", error: "" }));
    const result = await fetchLibraryFoods(createClient());
    setFoods(
      result.status === "ready"
        ? { status: "ready", list: result.data, error: "" }
        : { status: "error", list: [], error: result.status === "error" ? result.error : result.reason },
    );
  }, []);

  useEffect(() => {
    if (!request.open) {
      abortRef.current?.abort();
      return;
    }
    void loadFoods();
  }, [request.open, loadFoods]);

  useEffect(() => () => abortRef.current?.abort(), []);

  // Adım değişince odak içeriğin başına gelir (ekran okuyucu yeni adımı okur); yazı adımı alanı kendisi odaklar.
  useEffect(() => {
    if (!request.open || flow.step === "choose" || flow.step === "type") return;
    contentRef.current?.focus({ preventScroll: true });
  }, [flow.step, request.open]);

  const goTo = (step: Step, extra: Partial<FlowState> = {}) => {
    abortRef.current?.abort();
    patch({ step, error: "", ...extra });
  };

  const back = () => {
    if (flow.step === "parsing" || flow.step === "confirm") {
      const target: Step = flow.source === "label" ? (flow.step === "confirm" && flow.plan ? "label" : "photo") : "type";
      goTo(target, { saving: false });
      return;
    }
    if (flow.step === "label") {
      goTo("photo");
      return;
    }
    goTo("choose");
  };

  const toConfirmItems = (sources: ConfirmItem["original"][]) =>
    sources.map((original, index) => ({ draft: toMealDraft(original, `item-${index}`), original, saveToLibrary: false }));

  const parseText = async (text: string, source: Source) => {
    const clean = text.trim();
    if (!clean) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    patch({ step: "parsing", source, text: clean, error: "" });

    try {
      const result = await requestMealParse(clean, controller.signal);
      if (controller.signal.aborted) return;
      if (!result.ok) {
        patch({ step: "type", error: result.error });
        return;
      }
      setFlow((current) => {
        const items = result.data.items.map((item) => (current.slotExplicit ? { ...item, meal: current.slot } : item));
        const meals = new Set(items.map((item) => item.meal));
        return {
          ...current,
          step: "confirm",
          slot: meals.size === 1 ? items[0].meal : current.slot,
          items: toConfirmItems(items),
          notes: result.data.notes,
          expanded: null,
          itemErrors: {},
          error: "",
        };
      });
    } catch {
      // Panel kapandı ya da geri dönüldü: istek iptal edildi.
    }
  };

  const handleFile = async (file: File) => {
    patch({ preparingImage: true, error: "" });
    try {
      const image = await prepareLabelImage(file);
      patch({ image, preparingImage: false });
    } catch (error) {
      patch({ preparingImage: false, error: error instanceof Error ? error.message : "Fotoğraf hazırlanamadı." });
    }
  };

  const readLabel = async () => {
    const image = flow.image;
    if (!image) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    patch({ step: "parsing", source: "label", error: "" });

    try {
      const result = await requestLabelParse({ media_type: image.media_type, data: image.data }, controller.signal);
      if (controller.signal.aborted) return;
      if (!result.ok) {
        patch({ step: "photo", error: result.error });
        return;
      }
      const plan = planLabelAmount(result.data);
      if (!plan) {
        patch({
          step: "photo",
          error: `Etikette kalori değeri okunamadı.${result.data.notes ? ` ${result.data.notes}` : ""} Daha net bir fotoğrafla dene ya da yazarak ekle.`,
        });
        return;
      }
      patch({ step: "label", label: result.data, plan, amountText: String(plan.defaultAmount).replace(".", ",") });
    } catch {
      // İptal edildi.
    }
  };

  const continueLabel = () => {
    if (!flow.label || !flow.plan) return;
    const amount = Number(flow.amountText.replace(",", "."));
    const source = labelToDraftSource(flow.label, flow.plan, amount, flow.slot);
    patch({
      step: "confirm",
      items: toConfirmItems([{ ...source, library_food_id: null }]),
      notes: null,
      expanded: null,
      itemErrors: {},
    });
  };

  const updateItem = (key: string, next: Partial<ConfirmItem>) =>
    setFlow((current) => {
      const itemErrors = { ...current.itemErrors };
      delete itemErrors[key];
      return {
        ...current,
        items: current.items.map((item) => (item.draft.key === key ? { ...item, ...next } : item)),
        itemErrors,
        error: "",
      };
    });

  const removeItem = (key: string) =>
    setFlow((current) => ({
      ...current,
      items: current.items.filter((item) => item.draft.key !== key),
      expanded: current.expanded === key ? null : current.expanded,
    }));

  const confirm = async () => {
    if (flow.saving || flow.items.length === 0) return;
    const errors: Record<string, string> = {};
    const confirmed: ConfirmedMealItem[] = [];
    for (const item of flow.items) {
      const validated = validateMealDraft(item.draft);
      if (!validated.ok) {
        errors[item.draft.key] = validated.error;
        continue;
      }
      confirmed.push({
        values: validated.value,
        libraryFoodId: resolveLibraryFoodId(validated.value, item.original),
        saveToLibrary: item.saveToLibrary && isCorrectedItem(validated.value, item.original),
      });
    }
    if (Object.keys(errors).length > 0) {
      patch({ itemErrors: errors, expanded: Object.keys(errors)[0], error: "İşaretli kalemi düzelt." });
      return;
    }

    patch({ saving: true, error: "" });
    const result = await onSaveItems(confirmed, flow.source === "label" ? "" : flow.text);
    if (!result.ok) {
      patch({ saving: false, error: result.error });
      return;
    }
    const message = addedMessage(
      confirmed.map((item) => item.values.name),
      confirmed.map((item) => item.values.meal),
    );
    // Kaydedilen metin bir sonraki açılışta geri gelmesin (kapanış animasyonunda onay adımı görünür kalır).
    patch({ text: "" });
    onDone(result.data.libraryFailures > 0 ? `${message}. Bazı düzeltmeler kütüphaneye kaydedilemedi.` : message);
  };

  const addFood = async (food: LibraryFood) => {
    if (addingFoodId) return;
    setAddingFoodId(food.id);
    setFoodError("");
    const result = await onAddFood(food, flow.slot);
    setAddingFoodId(null);
    if (!result.ok) {
      setFoodError(result.error);
      return;
    }
    onDone(addedMessage([food.name], [flow.slot]));
  };

  const setVoiceTitle = useCallback((voiceTitle: string) => patch({ voiceTitle }), [patch]);

  const meals = flow.items.map((item) => item.draft.meal);
  const uniformSlot = flow.step === "confirm" ? (new Set(meals).size === 1 ? meals[0] : null) : flow.slot;
  const titles: Record<Step, string> = {
    choose: "Öğün ekle",
    type: "Yazarak ekle",
    voice: flow.voiceTitle,
    photo: "Etiket fotoğrafı",
    label: "Ne kadar yedin?",
    parsing: flow.source === "label" ? "Lumi etiketi okuyor…" : "Lumi ayrıştırıyor…",
    confirm: flow.items.length ? "Lumi şunları buldu" : "Kalem bulunamadı",
  };
  const canBack = flow.step !== "choose";
  const backLabel = flow.step === "type" || flow.step === "voice" || flow.step === "photo" ? "Yöntemlere dön" : "Geri";

  // Geri butonu başlığın (h2) dışında, başlık satırının ek alanında durur ve görsel olarak başa alınır (prototipteki
  // gibi başlığın solunda); başlığın erişilebilir adı yalnız adım adıdır. <1024'te panel tutamacının 44 px'lik vuruş
  // alanı başlık satırının üst 15 px'ine biner: z-[2] ile buton tutamacın üstünde kalır, üst kenarına dokunmak paneli
  // kapatmaz (ayrıştırılmış kalemler kaybolmaz).
  const headerExtra = (
    <>
      {canBack ? (
        <IconButton variant="tint" label={backLabel} onClick={back} className="relative z-[2] order-first">
          <SolarIcon name="alt-arrow-left" size={18} />
        </IconButton>
      ) : null}
      {uniformSlot ? (
        <span className="glass-tint flex-none rounded-full px-[10px] py-[5px] text-[12px] font-[650] leading-4 text-lm-pri-text">
          {MEAL_LABELS[uniformSlot]}
        </span>
      ) : null}
    </>
  );

  const methods: Method[] = [
    { key: "type", title: "Yaz", sub: "Lumi ayrıştırır", icon: "pen-new-square" },
    ...(voiceAvailable ? [{ key: "voice", title: "Sesle söyle", sub: "Konuş, Lumi yazsın", icon: "microphone" } as Method] : []),
    { key: "photo", title: "Etiket fotoğrafı", sub: "Besin değerleri tablosu", icon: "camera" },
  ];
  const visibleFoods = showAllFoods ? foods.list : foods.list.slice(0, visibleFoodsLimit);
  const totals = sumValidDrafts(flow.items.map((item) => item.draft));

  return (
    <Sheet
      open={request.open}
      onClose={onClose}
      title={titles[flow.step]}
      ariaLabel="Öğün ekle"
      size="lg"
      headerExtra={headerExtra}
    >
      <div ref={contentRef} tabIndex={-1} className="outline-none">
        {flow.step === "choose" ? (
          <>
            <MealSlotPicker value={flow.slot} onChange={(meal) => patch({ slot: meal, slotExplicit: true })} />

            <SectionCaption className="mt-4">Nasıl eklemek istersin?</SectionCaption>
            <div className={cn("mt-2 grid grid-cols-2 gap-2", methods.length === 3 ? "lg:grid-cols-3" : "lg:grid-cols-2")}>
              {methods.map((method, index) => (
                <button
                  key={method.key}
                  type="button"
                  onClick={() => goTo(method.key, method.key === "photo" ? { image: null } : {})}
                  className={cn(
                    "glass-tint lm-press lm-hv flex min-h-[84px] flex-col items-start gap-2 rounded-[20px] p-3 text-left text-lm-ink",
                    methods.length % 2 === 1 && index === methods.length - 1 && "col-span-2 lg:col-span-1",
                  )}
                >
                  <span aria-hidden="true" className="grid h-[38px] w-[38px] place-items-center rounded-[12px] bg-lm-pri-soft text-lm-pri-text">
                    <SolarIcon name={method.icon} variant="duotone" size={22} />
                  </span>
                  <span className="flex flex-col gap-px">
                    <span className="text-[15px] font-[650] leading-[19px]">{method.title}</span>
                    <span className="lm-mut text-[12px] font-medium leading-4">{method.sub}</span>
                  </span>
                </button>
              ))}
            </div>

            <SectionCaption className="mt-4">Kayıtlı öğünler</SectionCaption>
            <div className="mt-2" aria-busy={foods.status === "loading" || undefined}>
              {foods.status === "loading" && foods.list.length === 0 ? (
                <div className="flex flex-col gap-[6px]" aria-hidden="true">
                  {[0, 1].map((index) => (
                    <span key={index} className="glass-tint block h-[52px] animate-pulse rounded-[16px]" />
                  ))}
                </div>
              ) : foods.status === "error" ? (
                <div className="flex items-center justify-between gap-3">
                  <p className="lm-mut text-[14px] font-medium">{foods.error}</p>
                  <Button variant="tint" onClick={() => void loadFoods()}>
                    Tekrar dene
                  </Button>
                </div>
              ) : foods.list.length === 0 ? (
                <p className="lm-sub mx-1">
                  Henüz kayıtlı öğün yok. Onaylarken düzelttiğin kalemleri kütüphanene kaydedebilirsin.
                </p>
              ) : (
                <>
                  <ul className="flex flex-col gap-[6px]">
                    {visibleFoods.map((food) => (
                      <li key={food.id}>
                        <button
                          type="button"
                          onClick={() => void addFood(food)}
                          disabled={addingFoodId !== null}
                          aria-label={`${food.name}, ${formatInteger(food.kcal)} kcal. ${MEAL_TARGET_COPY[flow.slot].add}`}
                          className="glass-tint lm-press lm-hv flex min-h-[52px] w-full items-center gap-[10px] rounded-[16px] py-2 pl-[14px] pr-2 text-left text-lm-ink disabled:cursor-default"
                        >
                          <span className="flex min-w-0 flex-1 flex-col">
                            <span className="text-[14px] font-[650] leading-[18px] [overflow-wrap:anywhere]">{food.name}</span>
                            {food.serving_description ? (
                              <span className="lm-mut truncate text-[12px] font-medium leading-4">{food.serving_description}</span>
                            ) : null}
                          </span>
                          <span className="flex-none whitespace-nowrap text-[13px] font-[650]">{formatInteger(food.kcal)} kcal</span>
                          <span aria-hidden="true" className="grid h-[34px] w-[34px] flex-none place-items-center rounded-full text-lm-pri-text">
                            {addingFoodId === food.id ? <span className="lm-spin h-4 w-4" /> : <SolarIcon name="add-circle" size={20} />}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  {foods.list.length > visibleFoodsLimit ? (
                    <Button variant="ghost" className="mt-1" onClick={() => setShowAllFoods((value) => !value)}>
                      {showAllFoods ? "Daha az göster" : `Tümünü göster (${foods.list.length})`}
                    </Button>
                  ) : null}
                </>
              )}
              {foodError ? <StepError>{foodError}</StepError> : null}
            </div>
          </>
        ) : null}

        {flow.step === "type" ? (
          <TypeStep text={flow.text} error={flow.error} onChange={(text) => patch({ text, error: "" })} onSubmit={() => void parseText(flow.text, "text")} />
        ) : null}

        {flow.step === "voice" ? (
          <VoiceStep
            onTitle={setVoiceTitle}
            onParse={(text) => void parseText(text, "voice")}
            onEditText={(text) => goTo("type", { text: text || flow.text, source: "text" })}
          />
        ) : null}

        {flow.step === "photo" ? (
          <PhotoStep image={flow.image} preparing={flow.preparingImage} error={flow.error} onFile={(file) => void handleFile(file)} onRead={() => void readLabel()} />
        ) : null}

        {flow.step === "label" && flow.label && flow.plan ? (
          <LabelAmountStep
            label={flow.label}
            plan={flow.plan}
            amountText={flow.amountText}
            onAmountText={(amountText) => patch({ amountText })}
            onContinue={continueLabel}
          />
        ) : null}

        {flow.step === "parsing" ? <ParsingStep label={titles.parsing} /> : null}

        {flow.step === "confirm" ? (
          <>
            {flow.notes ? <LumiNote text={flow.notes} /> : null}
            {flow.items.length === 0 ? (
              <p className="glass-tint mt-3 rounded-[16px] p-4 text-center text-[14px] font-medium text-lm-ink2">
                Eklenecek kalem bulunamadı. Metni değiştirip tekrar dene.
              </p>
            ) : (
              <ul className={cn("flex flex-col gap-2", flow.notes && "mt-3")}>
                {flow.items.map((item, index) => {
                  const open = flow.expanded === item.draft.key;
                  const itemError = flow.itemErrors[item.draft.key];
                  const validated = validateMealDraft(item.draft);
                  const corrected = validated.ok && isCorrectedItem(validated.value, item.original);
                  const kcal = validated.ok ? validated.value.kcal : null;
                  const amount = validated.ok ? describeAmount(validated.value) : "";
                  const editorId = `meal-confirm-editor-${item.draft.key}`;
                  return (
                    <li
                      key={item.draft.key}
                      className={cn("glass-tint lm-rise rounded-[16px]", itemError && "border-[var(--rose)]")}
                      style={{ animationDelay: `${index * 80}ms` }}
                    >
                      <button
                        type="button"
                        aria-expanded={open}
                        aria-controls={open ? editorId : undefined}
                        onClick={() => patch({ expanded: open ? null : item.draft.key })}
                        className="flex min-h-[52px] w-full items-center gap-3 rounded-[16px] px-[14px] py-3 text-left text-lm-ink"
                      >
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="text-[15px] font-semibold leading-5 [overflow-wrap:anywhere]">
                            {item.draft.name || `Kalem ${index + 1}`}
                          </span>
                          {amount ? <span className="lm-mut text-[12px] font-medium leading-4">{amount}</span> : null}
                        </span>
                        <span className="flex-none whitespace-nowrap text-[14px] font-[650]">{kcal === null ? "—" : `${formatInteger(kcal)} kcal`}</span>
                        <SolarIcon name={open ? "alt-arrow-up" : "pen"} size={16} className="flex-none text-lm-pri-text" />
                        <span className="sr-only">{open ? "Düzenlemeyi kapat" : "Düzenle"}</span>
                      </button>
                      {itemError && !open ? <p className="lm-err mx-[14px] mb-3 mt-0">{itemError}</p> : null}
                      {open ? (
                        <div id={editorId} className="border-t border-lm-track px-[14px] pb-3 pt-3">
                          <MealItemEditor
                            draft={item.draft}
                            idPrefix={`confirm-${item.draft.key}`}
                            onChange={(draft) => updateItem(item.draft.key, { draft })}
                          />
                          {corrected ? (
                            <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-3 text-[14px] font-medium">
                              <input
                                type="checkbox"
                                checked={item.saveToLibrary}
                                onChange={(event) => updateItem(item.draft.key, { saveToLibrary: event.target.checked })}
                                className="h-5 w-5 flex-none accent-[var(--pri)]"
                              />
                              Düzeltmeyi kütüphaneme kaydet
                            </label>
                          ) : null}
                          {itemError ? <StepError>{itemError}</StepError> : null}
                          <Button variant="ghost" className="mt-1 text-lm-rose-text" onClick={() => removeItem(item.draft.key)}>
                            <SolarIcon name="trash-bin-minimalistic" size={18} />
                            Kalemi çıkar
                          </Button>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
            {flow.items.length ? (
              <p className="lm-sub mx-1 mt-2">
                {`Toplam ${formatInteger(totals.kcal)} kcal · ${formatMacroLine(totals.protein_g, totals.carbs_g, totals.fat_g)}`}
              </p>
            ) : null}
            {flow.error ? <StepError>{flow.error}</StepError> : null}
            <div className={cn(STEP_ACTIONS_CLASS, "mt-4")}>
              <Button variant="tint" onClick={back} disabled={flow.saving} className="h-[52px] flex-1 rounded-[18px] font-[650]">
                Düzelt
              </Button>
              <Button onClick={() => void confirm()} loading={flow.saving} disabled={flow.items.length === 0} className="flex-[2] px-3">
                {confirmLabelFor(meals)}
              </Button>
            </div>
          </>
        ) : null}
      </div>
    </Sheet>
  );
}
