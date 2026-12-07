"use client";

import { useRef, useState } from "react";
import type { MutationResult, NutritionDaySummary, NutritionMeal } from "@lumimate/shared";
import { SolarIcon } from "@/components/icons/solar";
import { OnlineRequiredNote } from "@/components/offline/PendingMark";
import { Button, IconButton, Sheet, TextField } from "@/components/ui/glass";
import { MEAL_LABELS } from "@/lib/features/nutrition/labels";
import {
  editMealDraft,
  entryToMealDraft,
  parseDraftNumber,
  startMealDraftEdit,
  validateMealDraft,
  type MealDraft,
  type MealDraftEdit,
  type MealDraftValues,
} from "@/lib/features/nutrition/meal-draft";
import { SAVED_MEAL_NAME_LENGTH, savedMealNameError, suggestSavedMealName } from "@/lib/features/nutrition/saved-meals";
import { describeAmount, formatInteger, mealEntriesInOrder, mealStartTime } from "@/lib/features/nutrition/view-model";
import { useCanWriteOnline } from "@/lib/offline/use-offline";
import { cn } from "@/lib/utils";
import { CountUpInteger } from "./CountUpInteger";
import { MacroSplitTube } from "./MacroSplitTube";
import { MealItemEditor } from "./MealItemEditor";

type MealEntry = NutritionDaySummary["entries"][number];

type MealDetailSheetProps = {
  open: boolean;
  meal: NutritionMeal | null;
  /** Öğünün günü: saat yalnız o gün girilen kayıtlardan okunur. */
  dayKey: string;
  /** Bugün: geçmiş günün öğünü "Bugüne tekrar ekle" ile bugüne kopyalanır. */
  todayKey: string;
  entries: MealEntry[];
  onClose: () => void;
  onAddToMeal: (meal: NutritionMeal) => void;
  onUpdate: (entry: MealEntry, values: MealDraftValues) => Promise<MutationResult<void>>;
  /** Silme sonrası "Geri al" toast'ını sayfa gösterir (silme toast kapanana kadar ertelenir, kalem hemen gizlenir). */
  onDelete: (entry: MealEntry) => Promise<MutationResult<void>>;
  /** Öğünün kalemlerini bugüne yeniden ekler; başarıda sayfa paneli kapatıp "Geri al"lı toast gösterir. */
  onRepeatToday: (entries: MealEntry[]) => Promise<MutationResult<unknown>>;
  /**
   * "Öğünü kaydet": öğünün bütün kalemleri verilen adla kayıtlı öğün olur ("Öğün ekle"de tek dokunuşla eklenir).
   * Başarıda sayfa "Geri al"lı toast gösterir.
   */
  onSaveMeal?: (name: string, entries: MealEntry[]) => Promise<MutationResult<unknown>>;
};

type EditingState = { id: string; edit: MealDraftEdit; expanded: boolean };

/** Düzenlenen kalemin canlı değerleri (kaydedilecek miktar, kalori ve makrolar; geçersiz alan 0). */
function draftPreview(draft: MealDraft) {
  const read = (value: string) => {
    const parsed = parseDraftNumber(value);
    return parsed === null || Number.isNaN(parsed) ? null : parsed;
  };
  return {
    amount: describeAmount({ quantity: read(draft.quantity), unit: draft.unit.trim() || null, grams: read(draft.grams) }),
    kcal: read(draft.kcal) ?? 0,
    protein_g: read(draft.protein_g) ?? 0,
    carbs_g: read(draft.carbs_g) ?? 0,
    fat_g: read(draft.fat_g) ?? 0,
  };
}

// Öğün detayı (P2 "Öğün detayı", P3 p12): üstte makro dağılımı (üç sıvılı cam tüp ve gramlar), ince çizgili kalemler
// (dokununca düzenle, çöp kutusu sil + geri al), geçmiş günde "Bugüne tekrar ekle" ve "Bu öğüne ekle". Düzenleme sade
// açılır: gram ve öğün; kalemin satırındaki miktar ve kalori kaydedilecek değeri canlı gösterir. Ad, miktar, birim, kalori ve makrolar "Tüm alanlar"dadır (gramı
// olmayan kalemde gram oranı kurulamadığı için doğrudan açık). Kapanış animasyonu sürerken son açık öğün gösterilir.
export function MealDetailSheet({
  open,
  meal,
  dayKey,
  todayKey,
  entries,
  onClose,
  onAddToMeal,
  onUpdate,
  onDelete,
  onRepeatToday,
  onSaveMeal,
}: MealDetailSheetProps) {
  const [shownMeal, setShownMeal] = useState<NutritionMeal | null>(meal);
  const canWrite = useCanWriteOnline();
  // Düzenleme oturumu açılıştaki kayıt değerlerini tutar: gram değişince kcal/makrolar ona oranla güncellenir.
  const [editing, setEditing] = useState<EditingState | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [repeating, setRepeating] = useState(false);
  const [error, setError] = useState("");
  // "Öğünü kaydet" formu: ad (kalem adlarından önerilir), kayıt sürüyor mu ve ad hatası.
  const [naming, setNaming] = useState<{ name: string; saving: boolean; error: string } | null>(null);
  // Bu açılışta kaydedilen ad: "Öğünü kaydet" yerine sonuç satırı görünür.
  const [savedAs, setSavedAs] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);

  // Açılan öğün değişince (ya da yeniden açılınca) düzenleme durumu sıfırlanır; kapanırken son öğün kalır.
  const [seen, setSeen] = useState({ open, meal });
  if (seen.open !== open || seen.meal !== meal) {
    setSeen({ open, meal });
    if (open && meal) {
      setShownMeal(meal);
      setEditing(null);
      setError("");
      setRepeating(false);
      setNaming(null);
      setSavedAs(null);
    }
  }

  const current = shownMeal ?? "breakfast";
  // Kalemler kayıt saatine göre (öğün satırındaki özetle aynı sıra).
  const list = mealEntriesInOrder(entries, current);
  const label = MEAL_LABELS[current];
  const time = mealStartTime(list, dayKey);
  const activeEditing = editing && list.some((entry) => entry.id === editing.id) ? editing : null;
  const preview = activeEditing ? draftPreview(activeEditing.edit.draft) : null;
  // Toplamlar düzenlenen kalemin canlı değerleriyle: satırdaki kalori ile öğün toplamı tutarlı kalır.
  const sum = (key: "kcal" | "protein_g" | "carbs_g" | "fat_g") =>
    list.reduce((total, entry) => total + (preview && entry.id === activeEditing?.id ? preview[key] : Number(entry[key])), 0);
  const totalKcal = sum("kcal");
  const pastDay = dayKey !== todayKey;
  const busy = busyId !== null || repeating || Boolean(naming?.saving);

  const startEdit = (entry: MealEntry) => {
    const draft = entryToMealDraft(entry);
    const grams = parseDraftNumber(draft.grams);
    // Gramı olmayan kalemde gram değişimi kaloriyi ölçekleyemez: tüm alanlar açık başlar.
    setEditing({ id: entry.id, edit: startMealDraftEdit(draft), expanded: grams === null || Number.isNaN(grams) || grams <= 0 });
  };

  const save = async (entry: MealEntry) => {
    if (!activeEditing || busy) return;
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
    if (busy) return;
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

  const startNaming = () => {
    setEditing(null);
    setError("");
    setNaming({ name: suggestSavedMealName(list.map((entry) => entry.name)), saving: false, error: "" });
    // Ad alanı odaklanır, öneri seçili gelir (yazınca yerine geçer).
    window.requestAnimationFrame(() => {
      nameInputRef.current?.focus();
      nameInputRef.current?.select();
    });
  };

  const saveMeal = async () => {
    if (!naming || !onSaveMeal || naming.saving || list.length === 0) return;
    const nameError = savedMealNameError(naming.name);
    if (nameError) {
      setNaming({ ...naming, error: nameError });
      return;
    }
    setNaming({ ...naming, saving: true, error: "" });
    const name = naming.name.trim();
    const result = await onSaveMeal(name, list);
    if (!result.ok) {
      setNaming((current) => (current ? { ...current, saving: false, error: result.error } : current));
      return;
    }
    setNaming(null);
    setSavedAs(name);
  };

  const repeatToday = async () => {
    if (busy || list.length === 0) return;
    setRepeating(true);
    setError("");
    const result = await onRepeatToday(list);
    setRepeating(false);
    if (!result.ok) setError(result.error);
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
          <span className="hidden whitespace-nowrap lg:inline">
            {" · "}
            <CountUpInteger value={totalKcal} /> kcal
          </span>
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
          <span className="flex-none whitespace-nowrap text-lm-footnote font-semibold lg:hidden">
            <CountUpInteger value={totalKcal} /> kcal
          </span>
        ) : null
      }
    >
      {/* Öğünün enerjisi makrolara nasıl bölünüyor: üç sıvılı cam tüp ve gramlar (düzenlerken canlı güncellenir). */}
      {list.length ? (
        <MacroSplitTube protein={sum("protein_g")} carbs={sum("carbs_g")} fat={sum("fat_g")} className="mb-[6px] mt-[2px]" />
      ) : null}
      <ul ref={listRef} tabIndex={-1} aria-label={`${label} kalemleri`} className="m-0 flex list-none flex-col p-0 outline-none">
        {list.map((entry, index) => {
          const isEditing = activeEditing?.id === entry.id;
          const live = isEditing ? preview : null;
          const amount = live ? live.amount : describeAmount(entry);
          const kcal = live ? live.kcal : entry.kcal;
          const editorId = `meal-entry-editor-${entry.id}`;
          const fieldsId = `${editorId}-fields`;

          return (
            // Kalemler ince çizgiyle ayrılır; düzenlenen kalem iç yüzey alır (panel dolgusuna 10 px taşar).
            <li
              key={entry.id}
              className={cn(
                index > 0 && (isEditing ? "border-t border-transparent" : "border-t border-[var(--line)]"),
                isEditing && "-mx-[10px] rounded-[14px] bg-[var(--tint)] px-[10px]",
              )}
            >
              <div className="flex min-h-14 items-center gap-[10px] py-[6px]">
                <button
                  type="button"
                  aria-expanded={isEditing}
                  aria-controls={isEditing ? editorId : undefined}
                  onClick={() => {
                    setError("");
                    if (isEditing) setEditing(null);
                    else startEdit(entry);
                  }}
                  disabled={busy}
                  className="-my-[6px] flex min-h-14 min-w-0 flex-1 flex-col justify-center rounded-[12px] py-[6px] text-left disabled:cursor-default"
                >
                  <span className="text-lm-body font-medium [overflow-wrap:anywhere]">{entry.name}</span>
                  {amount ? <span className="lm-mut text-lm-caption font-medium">{amount}</span> : null}
                  <span className="sr-only">{isEditing ? ", düzenlemeyi kapat" : ", düzenle"}</span>
                </button>
                {/* Düzenlerken kaydedilecek kalori (gram değişince canlı güncellenir). Sayım görseldir; ekran okuyucu
                    yalnız son değeri duyar. */}
                <span className="flex-none whitespace-nowrap text-lm-body font-semibold">
                  <span aria-hidden={isEditing || undefined}>
                    <CountUpInteger value={kcal} /> kcal
                  </span>
                  {isEditing ? (
                    <span className="sr-only" aria-live="polite">
                      {`${formatInteger(kcal)} kcal`}
                    </span>
                  ) : null}
                </span>
                {/* disabled yerine aria-disabled: silme sürerken ya da hata dönünce odak düğmede kalır (body'ye düşmez);
                    ikinci basışı remove() içindeki busy koruması yutar. */}
                <IconButton
                  variant="plain"
                  label={`${entry.name} kalemini sil`}
                  onClick={() => {
                    if (canWrite) remove(entry);
                  }}
                  aria-disabled={busy || !canWrite || undefined}
                  aria-busy={(busyId === entry.id && !isEditing) || undefined}
                  className="-mr-[10px] text-lm-rose-text aria-disabled:cursor-default aria-disabled:opacity-50"
                >
                  {busyId === entry.id && !isEditing ? <span aria-hidden="true" className="lm-spin h-4 w-4" /> : <SolarIcon name="trash-bin-minimalistic" size={19} />}
                </IconButton>
              </div>
              {isEditing && activeEditing ? (
                <div id={editorId} className="border-t border-[var(--line)] pb-[10px] pt-3">
                  <div id={fieldsId}>
                    <MealItemEditor
                      draft={activeEditing.edit.draft}
                      idPrefix={`entry-${entry.id}`}
                      expanded={activeEditing.expanded}
                      onChange={(key, value) =>
                        setEditing((prev) => (prev?.id === entry.id ? { ...prev, edit: editMealDraft(prev.edit, key, value) } : prev))
                      }
                    />
                  </div>
                  <button
                    type="button"
                    aria-expanded={activeEditing.expanded}
                    aria-controls={fieldsId}
                    onClick={() => setEditing((prev) => (prev?.id === entry.id ? { ...prev, expanded: !prev.expanded } : prev))}
                    className="lm-mut -mx-1 mt-1 inline-flex min-h-11 items-center gap-1 rounded-[10px] px-1 text-lm-footnote font-medium"
                  >
                    {activeEditing.expanded ? "Daha az alan" : "Tüm alanlar"}
                    <SolarIcon name={activeEditing.expanded ? "alt-arrow-up" : "alt-arrow-down"} size={16} />
                  </button>
                  <div className="mt-2 flex gap-2">
                    <Button variant="tint" className="flex-1" onClick={() => setEditing(null)} disabled={busy}>
                      Vazgeç
                    </Button>
                    <Button size="md" className="flex-1" onClick={() => save(entry)} loading={busyId === entry.id} disabled={!canWrite}>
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
      {/* Öğün kayıtları internet ister: çevrimdışıyken düzenleme, silme ve ekleme devre dışı. */}
      {!canWrite ? <OnlineRequiredNote className="mt-3" text="Öğünü değiştirmek için internet gerekli" /> : null}
      {/* Kayıtlı öğün: öğünün bütün kalemleri adlandırılıp saklanır, "Öğün ekle"de tek dokunuşla eklenir. */}
      {onSaveMeal && list.length > 0 ? (
        naming ? (
          <div className="mt-4">
            <TextField
              label="Kayıtlı öğünün adı"
              showLabel
              value={naming.name}
              maxLength={SAVED_MEAL_NAME_LENGTH}
              autoComplete="off"
              ref={nameInputRef}
              onChange={(event) => setNaming({ ...naming, name: event.target.value, error: "" })}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void saveMeal();
                }
              }}
              error={naming.error || null}
            />
            <div className="mt-2 flex gap-2">
              <Button variant="tint" className="flex-1" onClick={() => setNaming(null)} disabled={naming.saving}>
                Vazgeç
              </Button>
              <Button size="md" className="flex-1" onClick={() => void saveMeal()} loading={naming.saving} disabled={!canWrite}>
                Kaydet
              </Button>
            </div>
          </div>
        ) : savedAs ? (
          // Bu açılışta kaydedildi: bağlantı yerine sonuç (ikinci kez aynı adla kaydetme denemesi olmasın).
          <p className="mt-3 flex items-center gap-[6px] text-lm-footnote font-medium text-lm-ok-text">
            <SolarIcon name="check-circle" variant="bold" size={18} className="flex-none" />
            <span className="min-w-0">
              Kayıtlı öğünlere eklendi
              <span className="sr-only">{`: ${savedAs}`}</span>
            </span>
          </p>
        ) : (
          <button type="button" onClick={startNaming} disabled={busy || !canWrite} className="lm-link -ml-[6px] mt-3 inline-flex items-center gap-[6px] disabled:opacity-50">
            <SolarIcon name="bookmark" size={18} />
            Öğünü kaydet
          </button>
        )
      ) : null}
      {/* Ad yazılırken tek birincil eylem "Kaydet"tir: ekleme düğmeleri form kapanınca döner. */}
      {pastDay && list.length && !naming ? (
        <Button variant="tint" fullWidth className="mt-4" onClick={repeatToday} loading={repeating} disabled={busyId !== null || !canWrite}>
          <SolarIcon name="restart" size={20} />
          Bugüne tekrar ekle
        </Button>
      ) : null}
      {naming ? null : (
        <Button fullWidth className={pastDay && list.length ? "mt-2" : "mt-4"} onClick={() => onAddToMeal(current)} disabled={repeating || !canWrite}>
          <SolarIcon name="add-circle" size={20} />
          Bu öğüne ekle
        </Button>
      )}
    </Sheet>
  );
}
