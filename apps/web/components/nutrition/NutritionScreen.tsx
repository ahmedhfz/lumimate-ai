"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type HTMLAttributes, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import type { MealEntryInput, MutationResult, NutritionMeal, TaskDateKey } from "@lumimate/shared";
import { useHorizontalSwipe } from "@/components/dashboard/use-horizontal-swipe";
import { SolarIcon } from "@/components/icons/solar";
import { useShellAddAction } from "@/components/layout/shell-actions";
import { useIntroSaved, useOnboarding } from "@/components/onboarding/OnboardingContext";
import { Button, ErrorNotice, SegmentedControl, useLmReducedMotion, useRetry, useToast } from "@/components/ui/glass";
import { NUTRITION_CHANGED_EVENT } from "@/lib/events";
import { getTodayDateKey } from "@/lib/features/date/today-key";
import { GOAL_LABELS } from "@/lib/features/nutrition/labels";
import type { MealDraftValues } from "@/lib/features/nutrition/meal-draft";
import {
  addMealEntries,
  deleteMealEntries,
  deleteWeightLog,
  saveNutritionProfile,
  updateMealEntry,
  upsertWeightLog,
  type NutritionProfileValues,
} from "@/lib/features/nutrition/services/client";
import { savedItemsFromEntries } from "@/lib/features/nutrition/saved-meals";
import { deleteSavedMeal, saveSavedMeal } from "@/lib/features/nutrition/services/saved-meals";
import { NUTRITION_WEEK_ERROR, useNutritionDay } from "@/lib/features/nutrition/use-nutrition-day";
import { useNutritionWeek } from "@/lib/features/nutrition/use-nutrition-week";
import { useWeightHistory } from "@/lib/features/nutrition/use-weight-history";
import {
  addedMessage,
  defaultMealForTime,
  entryToMealInput,
  formatInteger,
  hideEntries,
  nutritionDayLabel,
  nutritionDayNav,
  nutritionDayPhrase,
  shiftNutritionDay,
  weightDeletedMessage,
  weightSavedMessage,
  weightTrendForDay,
} from "@/lib/features/nutrition/view-model";
import type { WeightLog } from "@/lib/features/nutrition/weight-history";
import { nutritionWeekNav, nutritionWeekStart, shiftNutritionWeek, type NutritionView } from "@/lib/features/nutrition/weekly";
import { clearQuickAddFromUrl, readQuickAdd, type ShareProblem, type SharedPhoto } from "@/lib/quick-entry";
import { discardSharedPhoto, takeSharedPhoto } from "@/lib/sw/client";
import { cn } from "@/lib/utils";
import { GoalsSheet } from "./GoalsSheet";
import { KcalSummaryCard } from "./KcalSummaryCard";
import { MealAddSheet, type MealAddMethod, type MealAddRequest, type MealDraftSummary } from "./MealAddSheet";
import { MealDetailSheet } from "./MealDetailSheet";
import { MealAddMethods, MealRows } from "./MealList";
import { NutritionDayNav } from "./NutritionDayNav";
import { NutritionWeekNav } from "./NutritionWeekNav";
import { NutritionWeekView, WeekLoadingState } from "./NutritionWeekView";
import { useDeferredMealDelete } from "./use-deferred-meal-delete";
import { useNutritionView } from "./use-nutrition-view";
import { useVoiceInputAvailable } from "./use-voice-input";
import { useWaterLog } from "./use-water-log";
import { WATER_STEP_ML, WaterGlassCard, WeightTrendCard } from "./WaterWeightCards";
import { WeeklyKcalCard } from "./WeeklyKcalCard";
import { WeightHistorySheet } from "./WeightHistorySheet";
import { WeightSheet } from "./WeightSheet";
import styles from "./nutrition.module.css";

type MealEntry = NonNullable<ReturnType<typeof useNutritionDay>["day"]>["entries"][number];

const titleId = "nutrition-title";

// Paylaş menüsünden gelen fotoğraf kullanılamadığında söylenen (fotoğrafın aslı galeride durur).
const SHARE_NOTICES: Record<ShareProblem | "missing" | "no-goals" | "unreadable", string> = {
  "too-large": "Fotoğraf çok büyük. Daha küçük bir fotoğraf paylaş.",
  unsupported: "Paylaşılan dosya fotoğraf değil. Öğün için bir fotoğraf paylaş.",
  failed: "Paylaşılan fotoğraf alınamadı. Yeniden paylaş.",
  retry: "Fotoğraf alınamadı. Uygulama açılmışken yeniden paylaş.",
  missing: "Paylaşılan fotoğraf bulunamadı. Yeniden paylaş.",
  "no-goals": "Öğün fotoğrafı için önce beslenme hedeflerini kur, sonra fotoğrafı yeniden paylaş.",
  unreadable: "Beslenme açılamadı. Bağlantı gelince fotoğrafı yeniden paylaş.",
};

// Başlık: sayfa adı ve sağında Gün | Hafta seçimi, altında hedef satırı, sonra gün ya da hafta gezinmesi (≥768'de
// hepsi tek satır); bütün durumlarda (yükleniyor, hata, veri, iki görünüm) aynı yerde render edilir: gün, hafta ya da
// görünüm değişirken düğmeler DOM'da kalır, odak kaybolmaz. Hedef satırı, hedefler paneli açılabildiğinde (gün
// görünümü, profil okunmuş) kalemli bir düğmedir: hedefe dokununca hedefler düzenlenir. Dokunmatikte başlıkta yatay
// kaydırma günü ya da haftayı değiştirir (dikey kaydırma tarayıcıda kalır: touch-action pan-y).
function Header({
  subtitle,
  segment,
  nav,
  gesture,
  onEditGoals,
  placeholder = false,
}: {
  subtitle?: string;
  segment: ReactNode;
  nav: ReactNode;
  gesture?: HTMLAttributes<HTMLDivElement>;
  onEditGoals?: () => void;
  /** İlk okuma sürerken (profil bilinmiyor): Gün | Hafta, hedef satırı ve gezinmenin yeri iskeletle tutulur. */
  placeholder?: boolean;
}) {
  if (placeholder && !subtitle && !segment && !nav) {
    return (
      <div className={cn(styles.header, "lm-rise")}>
        <h1 id={titleId} className={cn("lm-h1", styles.headerTitle)}>
          Beslenme
        </h1>
        <HeaderSkeleton />
      </div>
    );
  }
  return (
    <div {...gesture} className={cn(styles.header, "lm-rise", gesture && "touch-pan-y touch-pinch-zoom")}>
      <h1 id={titleId} className={cn("lm-h1", styles.headerTitle)}>
        Beslenme
      </h1>
      {segment}
      {subtitle ? (
        <div className={styles.headerSub}>
          {onEditGoals ? (
            // 21 px'lik satırın dokunma alanı 44 px'e uzar (negatif kenar boşluğu: satır yüksekliği değişmez).
            <button
              type="button"
              data-swipe-ignore=""
              aria-label={`Hedefleri düzenle: ${subtitle}`}
              onClick={onEditGoals}
              className="lm-sub lm-press -my-[8px] inline-flex min-h-11 max-w-full items-center gap-[6px] rounded-[10px] text-left"
            >
              <span className="min-w-0 truncate">{subtitle}</span>
              <SolarIcon name="pen" size={15} className="flex-none text-lm-pri-text" />
            </button>
          ) : (
            <p className="lm-sub">{subtitle}</p>
          )}
        </div>
      ) : null}
      {nav ? <div className={styles.headerNav}>{nav}</div> : null}
    </div>
  );
}

const viewOptions = [
  { value: "day", label: "Gün" },
  { value: "week", label: "Hafta" },
] as const satisfies readonly { value: NutritionView; label: string }[];

// Başlığın iskeleti: Gün | Hafta (44 px), hedef satırı (düğme satırı 28 px) ve gün gezinmesi (gün adı + iki ok, 44 px).
// Hedefler kurulmuş hesapta veri gelince başlık uzamaz, halka ve kartlar aşağı itilmez (eskiden ~90 px kayıyordu).
function HeaderSkeleton() {
  return (
    <>
      <span aria-hidden="true" className={cn(styles.viewSegment, "block h-11 animate-pulse rounded-[14px] bg-lm-track")} />
      <span aria-hidden="true" className={cn(styles.headerSub, "flex h-[28px] items-center")}>
        <span className="block h-[12px] w-[150px] animate-pulse rounded-full bg-lm-track" />
      </span>
      <span aria-hidden="true" className={cn(styles.headerNav, "flex h-11 items-center gap-3 md:w-[164px]")}>
        <span className="block h-[14px] w-[56px] flex-none animate-pulse rounded-full bg-lm-track" />
        <span className="flex-1" />
        <span className="block h-11 w-11 flex-none animate-pulse rounded-full bg-lm-track" />
        <span className="block h-11 w-11 flex-none animate-pulse rounded-full bg-lm-track" />
      </span>
    </>
  );
}

function LoadingState() {
  return (
    <div role="status" aria-label="Beslenme verileri yükleniyor" className={styles.grid}>
      {/* İskelet gerçek düzeni tutar: boş cam halka ve üç boş şişe (veri gelince içerik zıplamaz). */}
      <span aria-hidden="true" className={cn(styles.kcal, styles.kcalHero, "animate-pulse")}>
        <span className={styles.skeletonRing} />
        <span className={styles.vials}>
          {[0, 1, 2].map((index) => (
            <span key={index} className={styles.vialCol}>
              <span className={styles.skeletonVial} />
              <span className="mt-[10px] block h-[10px] w-[38px] rounded-full bg-lm-track" />
              <span className="mt-[8px] block h-[12px] w-[26px] rounded-full bg-lm-track" />
            </span>
          ))}
        </span>
      </span>
      {/* "Öğün ekle" başlığı ve dört yöntem küresi, altında dört öğün satırlı kart (MealAddMethods + MealRows). */}
      <span aria-hidden="true" className={cn(styles.col, "flex flex-col gap-d-14")}>
        <span className="block animate-pulse">
          {/* Satır kutuları gerçek yazı satırlarının yüksekliğinde (başlık 22 px, küre etiketi 18 px). */}
          <span className="mb-d-10 flex h-[22px] items-center px-[4px]">
            <span className="block h-[14px] w-[84px] rounded-full bg-lm-track" />
          </span>
          <span className={styles.methods}>
            {[0, 1, 2, 3].map((index) => (
              <span key={index} className={styles.method}>
                <span className="block h-[58px] w-[58px] rounded-full bg-lm-track md:h-[62px] md:w-[62px]" />
                <span className="flex h-[18px] items-center">
                  <span className="block h-[10px] w-[44px] rounded-full bg-lm-track" />
                </span>
              </span>
            ))}
          </span>
        </span>
        <span className="glass-card block h-[226px] animate-pulse rounded-[20px]" />
      </span>
    </div>
  );
}

const errorTitle = "Beslenme verileri alınamadı";

function ErrorState({ message, onRetry, retrying }: { message: string; onRetry: () => void; retrying: boolean }) {
  // Servisin genel hata metni başlıkla aynıysa tekrar edilmez; yerine ne yapılacağı yazılır.
  const detail = !message || message.replace(/\.$/, "") === errorTitle ? "Bağlantını kontrol edip tekrar dene." : message;
  return (
    <ErrorNotice
      title={`${errorTitle}.`}
      description={detail}
      onRetry={onRetry}
      retrying={retrying}
      className="lg:max-w-[640px]"
    />
  );
}

// Hedef kurulmamış: kart değil, zeminde kısa bir çağrı. Boş cam halka, hedefler kurulunca sıvıyla dolacak kalori
// halkasının yeridir (aynı tüp, içi boş).
function EmptyState({ onSetup }: { onSetup: () => void }) {
  return (
    <section
      aria-labelledby="nutrition-empty-title"
      className="lm-rise flex flex-col gap-d-18 lg:max-w-[560px]"
      style={{ animationDelay: "60ms" }}
    >
      <div className="flex items-center gap-d-16">
        <span aria-hidden="true" className={styles.emptyRing}>
          <svg viewBox="0 0 152 152" className="absolute inset-0 h-full w-full">
            <circle cx="76" cy="76" r="64" className={styles.ringTube} />
            <circle cx="76" cy="76" r="72" className={styles.ringEdge} />
            <circle cx="76" cy="76" r="56" className={styles.ringEdge} />
          </svg>
          <SolarIcon name="chef-hat-minimalistic" size={30} />
        </span>
        <div className="min-w-0">
          <h2 id="nutrition-empty-title" className="text-lm-title3 font-semibold">
            Günlük hedeflerin henüz yok
          </h2>
          <p className="lm-sub mt-1">Boyuna, kilona, hedefine ve hareketine göre hesaplayalım.</p>
        </div>
      </div>
      <Button className="w-full md:w-auto md:self-start" onClick={onSetup}>
        Hedeflerini kuralım
      </Button>
    </section>
  );
}

type SavedMeal = { names: string[]; meals: NutritionMeal[]; dayKey: TaskDateKey; ids: string[] };

// Beslenme ekranı (SPEC §4, P2 Mobil-10, P3 Web-10). Başlıktaki Gün | Hafta seçimi URL'dedir (?view=week);
// hafta görünümü NutritionWeekView'dur (veri useNutritionWeek, hesaplar weekly.ts). Gün görünümünün verisi:
// useNutritionDay (seçili gün + bugüne göre 7 gün); bütün yazmalar RPC ile runMutation üzerinden seçili güne yapılır
// (hafta görünümünden öğün ve kilo eklemesi bugüne) ve sonrasında veri yeniden okunur. Başlıktaki gezinmeyle
// (dokunmatikte başlıkta yatay kaydırmayla da) bugün ya da en çok 30 gün öncesi seçilir (unutulan öğün sonradan
// girilir); haftalık grafiğin penceresi bugüne göre kalır, seçili gün penceredeyse grafikte vurgulanır.
// Gün değişince komşu günler önceden okunduysa yeni gün hemen gelir; okunmadıysa önceki günün kartları yeni gün
// okunurken soluk ve etkisiz (inert) kalır: o arada ekleme, düzenleme ve su dokunuşu eski güne yazılamaz ("+" seçili
// güne yazar). Profil yoksa hedef kurulumu Beslenme tanıtımına (onboarding katmanı) bırakılır; tanıtım kaydedince veri
// yenilenir. Ana ekran kısayolu `?add=meal[&method=camera]` öğün ekleme panelini (kamerayla) açar (lib/quick-entry.ts).
export function NutritionScreen() {
  const searchParams = useSearchParams();
  const {
    todayKey,
    dayKey,
    day: currentDay,
    previous,
    dayFetchedAt,
    profile: knownProfile,
    week: loadedWeek,
    loading,
    error,
    reload,
    runMutation,
    selectDay,
  } = useNutritionDay({ includeWeek: true, prefetch: true });
  // Gün | Hafta seçimi ve haftası URL'de; hafta verisi yalnız hafta görünümünde okunur (önbellek görünümler arasında kalır).
  const { view, weekStart, setView } = useNutritionView(todayKey);
  const weekData = useNutritionWeek({ weekStart, todayKey, enabled: view === "week" });
  // Yeni gün okunurken önceki günün verisi (yalnız profil varken; boş durum yerine iskelet gösterilmez).
  const stale = !currentDay && loading && Boolean(previous?.day.profile);
  const loadedDay = currentDay ?? (stale && previous ? previous.day : null);
  // Gösterilen verinin günü: öğün saatleri ve kilo eğilimi veriyle tutarlı kalsın (başlık seçili günü gösterir).
  const shownKey = currentDay ? dayKey : (previous?.dayKey ?? dayKey);
  // "Tekrar dene": okuma sürerken not ve odaktaki düğme yerinde kalır (spinner'lı).
  const { retrying, retry } = useRetry(reload);
  const { hiddenIds, deleteEntry } = useDeferredMealDelete(runMutation);
  // Eklemesi "Geri al"la silinmekte olan kalemler: silme yazılana kadar ekrandan çıkar.
  const [undoneIds, setUndoneIds] = useState<ReadonlySet<string>>(() => new Set());
  const hidden = useMemo(
    () => (undoneIds.size ? new Set([...hiddenIds, ...undoneIds]) : hiddenIds),
    [hiddenIds, undoneIds],
  );
  // Silinmesi "Geri al" süresince ertelenen kalemler ekrandan (toplamlar ve haftalık çubuk dahil) çıkarılır.
  const { day, week } = useMemo(
    () => (loadedDay ? hideEntries(loadedDay, loadedWeek, hidden) : { day: null, week: loadedWeek }),
    [loadedDay, loadedWeek, hidden],
  );
  const { showToast } = useToast();
  const { openIntro } = useOnboarding();
  const voiceAvailable = useVoiceInputAvailable();
  const profile = day?.profile ?? null;

  const waterServer = useMemo(
    () => (day ? { day: shownKey, waterMl: day.water_ml, logs: day.water_logs, fetchedAt: dayFetchedAt } : null),
    [day, shownKey, dayFetchedAt],
  );
  const water = useWaterLog({ server: waterServer, reload });

  const [addRequest, setAddRequest] = useState<MealAddRequest>({ open: false, meal: "breakfast", explicit: false });
  const [mealDraft, setMealDraft] = useState<MealDraftSummary | null>(null);
  const [detail, setDetail] = useState<{ open: boolean; meal: NutritionMeal | null }>({ open: false, meal: null });
  const [goalsOpen, setGoalsOpen] = useState(false);
  const [weightOpen, setWeightOpen] = useState(false);
  // Kilo geçmişi paneli (kilo kartına dokununca); kayıtlar panel açılınca okunur.
  const [historyOpen, setHistoryOpen] = useState(false);
  const weightHistory = useWeightHistory({ open: historyOpen, todayKey });
  // Hafta görünümünden açılan kilo panelinin başlangıç değeri (aralıktaki en son kilo).
  const [weekWeightStartKg, setWeekWeightStartKg] = useState<number | null>(null);
  const segmentRef = useRef<HTMLDivElement>(null);
  const reduceMotion = useLmReducedMotion();
  const profileEditTimer = useRef<number | undefined>(undefined);
  // Son öğün kaydı: başarı metnine gün eklemek ve "Geri al" için (metni MealAddSheet üretir; hangi güne yazıldığını
  // ve kimlikleri bilmez).
  const lastSavedMeal = useRef<SavedMeal | null>(null);

  useEffect(() => () => window.clearTimeout(profileEditTimer.current), []);

  // Hedefler panelinden "Boy, kilo, hedef ve hareketini güncelle": panel kapanır (odak halkaya döner), ardından Beslenme
  // tanıtımı mevcut profille ön dolu açılır; kaydedince useIntroSaved veriyi yeniden okur (Ayarlar'daki profil → kişisel
  // bilgi düzenlemesiyle aynı sıra).
  const openProfileEdit = () => {
    setGoalsOpen(false);
    window.clearTimeout(profileEditTimer.current);
    profileEditTimer.current = window.setTimeout(() => openIntro("nutrition"), reduceMotion ? 0 : 240);
  };

  // Beslenme tanıtımı (hedef kurulumu) ya da profilden kişisel bilgi düzenlemesi kaydedilince profil, hedefler ve
  // bugünün kilosu yeniden okunur (OnboardingContext sözleşmesi).
  useIntroSaved((flow) => {
    if (flow === "nutrition" || flow === "personal") void reload();
  });

  // Asistan beslenme verisini değiştirdi (su/öğün yazdı ya da geri aldı; lib/events.ts): gün ve hafta yeniden okunur.
  const reloadWeek = weekData.reload;
  useEffect(() => {
    const handleNutritionChanged = () => {
      void reload();
      void reloadWeek();
    };
    window.addEventListener(NUTRITION_CHANGED_EVENT, handleNutritionChanged);
    return () => window.removeEventListener(NUTRITION_CHANGED_EVENT, handleNutritionChanged);
  }, [reload, reloadWeek]);

  const openMealAdd = useCallback((meal?: NutritionMeal, method?: MealAddMethod, photo?: File) => {
    setDetail((current) => ({ ...current, open: false }));
    setAddRequest({ open: true, meal: meal ?? defaultMealForTime(), explicit: Boolean(meal), method, ...(photo ? { photo } : {}) });
  }, []);

  // Paneller modal olduğu için gün değişirken açık olmaz; yine de kapalı duruma çekilir. Öğün ekleme taslağı korunur.
  const closeSheets = () => {
    setDetail((current) => (current.open ? { ...current, open: false } : current));
    setAddRequest((current) => (current.open ? { ...current, open: false } : current));
    setGoalsOpen(false);
    setWeightOpen(false);
    setHistoryOpen(false);
  };

  const changeDay = (nextDay: TaskDateKey) => {
    closeSheets();
    selectDay(nextDay);
  };

  // Gün → Hafta: gün görünümünde seçili günün haftası açılır. Hafta → Gün: seçili gün olduğu gibi kalır.
  const changeView = (next: NutritionView) => {
    closeSheets();
    setView(next, next === "week" ? nutritionWeekStart(dayKey) : weekStart);
  };

  const changeWeek = (nextWeek: TaskDateKey) => setView("week", nextWeek);

  // Haftalık çubuktan gün: gün görünümü o günle açılır. Çubuk hafta görünümüyle DOM'dan kalkar; odak (klavyede) seçili
  // "Gün" düğmesine geçer, body'ye düşmez.
  const openDayFromWeek = (nextDay: TaskDateKey) => {
    segmentRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    setView("day", weekStart);
    changeDay(nextDay);
  };

  // Hafta görünümünden öğün ekleme (boş durum ve "+"): gün görünümünde bugün açılır ve panel bugüne yazar (seçili geçmiş
  // güne ya da gösterilen haftaya yazıldığı sanılmasın).
  const openTodayMealAdd = () => {
    setView("day", weekStart);
    changeDay(todayKey);
    openMealAdd();
  };

  // Paylaş menüsünden gelen fotoğraf (worker cihazdaki paylaşım önbelleğine yazdı): alınıp kamera fotoğrafı gibi analize
  // verilir. Hedefler kurulmamışsa ya da Beslenme okunamadıysa fotoğraf silinir ve ne olduğu söylenir.
  const receiveSharedPhoto = useCallback(
    async (shared: SharedPhoto, profileKnown: boolean, readFailed: boolean) => {
      if ("problem" in shared) {
        showToast({ text: SHARE_NOTICES[shared.problem], kind: "info" });
        return;
      }
      if (!profileKnown) {
        void discardSharedPhoto(shared.id);
        showToast({ text: SHARE_NOTICES[readFailed ? "unreadable" : "no-goals"], kind: "info" });
        return;
      }
      const photo = await takeSharedPhoto(shared.id);
      if (!photo) {
        showToast({ text: SHARE_NOTICES.missing, kind: "info" });
        return;
      }
      openMealAdd(undefined, "camera", photo);
    },
    [openMealAdd, showToast],
  );

  // Ana ekran kısayolu (?add=meal, kamera için &method=camera) ve paylaşılan fotoğraf (&method=shared): ilk okuma bitince
  // bir kez işlenir ve parametreler adresten silinir (yenileme ve geri tuşu paneli yeniden açmaz). Hedefler kuruluysa öğün
  // ekleme paneli (kamerayla) açılır; kurulmamışsa ya da okunamadıysa normal ekran kalır (hedef kurulumu Beslenme
  // tanıtımının kendi kuralıyla açılır).
  const quickAdd = readQuickAdd(searchParams);
  const quickMeal = quickAdd?.kind === "meal" ? quickAdd : null;
  const quickKey = quickMeal ? searchParams.toString() : null;
  const quickMethod = quickMeal?.method === "camera" ? "camera" : undefined;
  // Öğün hatırlatmasından gelen adres (&meal=lunch): panel saatten bağımsız o öğünle açılır.
  const quickMealKind = quickMeal && quickMeal.method !== "shared" ? quickMeal.meal : undefined;
  const quickShared = quickMeal?.method === "shared" ? quickMeal.shared : null;
  const handledQuickAdd = useRef<string | null>(null);
  useEffect(() => {
    if (quickKey === null) {
      handledQuickAdd.current = null;
      return;
    }
    if (loading || handledQuickAdd.current === quickKey) return;
    handledQuickAdd.current = quickKey;
    clearQuickAddFromUrl();
    if (quickShared) void receiveSharedPhoto(quickShared, Boolean(knownProfile), Boolean(error));
    else if (knownProfile) openMealAdd(quickMealKind, quickMethod);
  }, [quickKey, quickMethod, quickMealKind, quickShared, loading, knownProfile, error, openMealAdd, receiveSharedPhoto]);

  // Profil son okumadan: gün değişip yeni gün okunurken de "+" yerinde kalır (öğün ekleme paneli bağlı kalır).
  useShellAddAction(
    knownProfile ? { label: "Öğün ekle", onAdd: () => (view === "week" ? openTodayMealAdd() : openMealAdd()) } : null,
  );

  const dayNav = nutritionDayNav(dayKey, todayKey);
  const weekNav = nutritionWeekNav(weekStart, todayKey);
  const swipe = useHorizontalSwipe<HTMLDivElement>((direction) => {
    if (view === "week") {
      if (direction < 0 ? !weekNav.canGoBack : !weekNav.canGoForward) return;
      changeWeek(shiftNutritionWeek(weekStart, direction, todayKey));
      return;
    }
    if (direction < 0 ? !dayNav.canGoBack : !dayNav.canGoForward) return;
    changeDay(shiftNutritionDay(dayKey, direction, todayKey));
  });

  // Eklenen kalemlerin "Geri al"ı: kalemler hemen gizlenir, silme yazılıp veri yeniden okununca gizleme kalkar. Hata
  // olursa kalemler geri görünür ve bildirilir.
  const undoAdded = (ids: readonly string[]) => {
    const setHidden = (on: boolean) =>
      setUndoneIds((current) => {
        const next = new Set(current);
        ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
        return next;
      });
    setHidden(true);
    void runMutation((supabase) => deleteMealEntries(supabase, ids)).then((result) => {
      setHidden(false);
      if (!result.ok) showToast({ text: result.error, kind: "info" });
    });
  };

  const updateEntry = async (entry: MealEntry, values: MealDraftValues) => {
    const result = await runMutation((supabase) => updateMealEntry(supabase, entry.id, entry.eaten_on as TaskDateKey, values));
    if (result.ok) showToast({ text: "Kalem güncellendi", kind: "done" });
    return result;
  };

  const saveEntries = async (entries: MealEntryInput[], rawText: string): Promise<MutationResult<void>> => {
    const written: { day?: TaskDateKey } = {};
    const result = await runMutation((supabase, selectedDay) => {
      written.day = selectedDay;
      return addMealEntries(supabase, selectedDay, entries, rawText.trim().slice(0, 1000) || null);
    });
    lastSavedMeal.current =
      result.ok && written.day
        ? { names: entries.map((entry) => entry.name), meals: entries.map((entry) => entry.meal), dayKey: written.day, ids: result.data }
        : null;
    return result.ok ? { ok: true, data: undefined } : result;
  };

  // Kayıt toast'ı: geçmiş güne eklenince başarı metni günü söyler ("Yumurta dün kahvaltıya eklendi"); metin son kaydın
  // standart metni değilse (başka bir bildirim) olduğu gibi gösterilir. "Geri al" eklenen kalemleri siler; kimlik
  // dönmediyse (beklenmez) tek öğüne eklenen kayıt görünen gündeyse "Öğünü aç" öğün detayını açar.
  const showMealAddedToast = (message: string) => {
    const saved = lastSavedMeal.current;
    lastSavedMeal.current = null;
    const standard = saved !== null && message === addedMessage(saved.names, saved.meals);
    const text = saved && standard ? addedMessage(saved.names, saved.meals, nutritionDayPhrase(saved.dayKey, getTodayDateKey())) : message;
    if (saved && saved.ids.length > 0) {
      const ids = saved.ids;
      showToast({ text, kind: "done", onUndo: () => undoAdded(ids) });
      return;
    }
    const meal = saved && new Set(saved.meals).size === 1 ? saved.meals[0] : null;
    if (saved && meal && saved.dayKey === dayKey) {
      showToast({ text, kind: "done", undoLabel: "Öğünü aç", onUndo: () => setDetail({ open: true, meal }) });
      return;
    }
    showToast({ text, kind: "done" });
  };

  // Öğün detayındaki "Öğünü kaydet": bütün kalemler adlandırılmış kayıtlı öğün olur ("Öğün ekle"de tek dokunuş). "Geri
  // al" kaydı siler.
  const saveMealAsFavorite = async (name: string, entries: MealEntry[]) => {
    // Günün kayıtları değişmez: yeniden okuma gerekmez.
    const result = await runMutation((supabase) => saveSavedMeal(supabase, { id: null, name, items: savedItemsFromEntries(entries) }), {
      reload: false,
    });
    if (result.ok) {
      const saved = result.data;
      showToast({
        text: `“${saved.name}” kayıtlı öğünlere eklendi`,
        kind: "done",
        onUndo: () =>
          void runMutation((supabase) => deleteSavedMeal(supabase, saved.id), { reload: false }).then((undone) => {
            if (!undone.ok) showToast({ text: undone.error, kind: "info" });
          }),
      });
    }
    return result;
  };

  // Öğün detayındaki "Bugüne tekrar ekle": geçmiş günün öğünü aynı değerlerle bugüne yazılır (seçili gün değişmez).
  const repeatToToday = async (entries: MealEntry[]) => {
    const items = entries.map(entryToMealInput);
    const result = await runMutation((supabase) => addMealEntries(supabase, getTodayDateKey(), items, null));
    if (result.ok) {
      setDetail((current) => ({ ...current, open: false }));
      const text = addedMessage(
        entries.map((entry) => entry.name),
        items.map((item) => item.meal),
        "bugün",
      );
      const ids = result.data;
      showToast(ids.length > 0 ? { text, kind: "done", onUndo: () => undoAdded(ids) } : { text, kind: "done" });
    }
    return result;
  };

  const saveWeight = async (weightKg: number) => {
    const written: { day?: TaskDateKey } = {};
    const result = await runMutation((supabase, selectedDay) => {
      written.day = selectedDay;
      return upsertWeightLog(supabase, selectedDay, weightKg);
    });
    if (result.ok) {
      setWeightOpen(false);
      const today = getTodayDateKey();
      showToast({ text: weightSavedMessage(weightKg, written.day ?? today, today), kind: "done" });
    }
    return result;
  };

  // Hafta görünümünden kilo: her zaman bugüne yazılır (gün görünümünde seçili geçmiş güne değil); hafta yeniden okunur.
  const saveWeightToday = async (weightKg: number) => {
    const today = getTodayDateKey();
    const result = await runMutation((supabase) => upsertWeightLog(supabase, today, weightKg));
    if (result.ok) {
      setWeightOpen(false);
      showToast({ text: weightSavedMessage(weightKg, today, today), kind: "done" });
      void weekData.reload();
    }
    return result;
  };

  // Kilo geçmişinden düzeltme ve silme: kayıt kendi gününe yazılır (seçili günden bağımsız); gün, geçmiş ve (hafta
  // görünümündeyse) hafta yeniden okunur. Silmenin "Geri al"ı kaydı aynı değerle yeniden yazar.
  const refreshWeights = () => {
    void weightHistory.reload();
    if (view === "week") void weekData.reload();
  };

  const saveHistoryWeight = async (day: TaskDateKey, weightKg: number) => {
    const result = await runMutation((supabase) => upsertWeightLog(supabase, day, weightKg));
    if (result.ok) {
      refreshWeights();
      showToast({ text: weightSavedMessage(weightKg, day, getTodayDateKey(), { updated: true }), kind: "done" });
    }
    return result;
  };

  const deleteHistoryWeight = async (log: WeightLog) => {
    const result = await runMutation((supabase) => deleteWeightLog(supabase, log.day));
    if (result.ok) {
      refreshWeights();
      showToast({
        text: weightDeletedMessage(log.day, getTodayDateKey()),
        kind: "done",
        onUndo: () =>
          void runMutation((supabase) => upsertWeightLog(supabase, log.day, log.kg)).then((undone) => {
            if (undone.ok) refreshWeights();
            else showToast({ text: undone.error, kind: "info" });
          }),
      });
    }
    return result;
  };

  const saveGoals = async (values: NutritionProfileValues) => {
    const result = await runMutation((supabase) => saveNutritionProfile(supabase, values, null));
    if (result.ok) {
      setGoalsOpen(false);
      showToast({ text: "Beslenme hedeflerin güncellendi", kind: "done" });
    }
    return result;
  };

  // Günlük hedef sayfada yalnız burada yazar (halka kalanı, haftalık kart hedef üstü günleri gösterir). Profil son
  // okumadan (günden bağımsız): gün değişip yeni gün okunurken başlık ve gezinme yerinde kalır. Profil yokken alt satır
  // yoktur.
  const subtitle = knownProfile
    ? `Hedef ${formatInteger(knownProfile.kcal_target)} kcal · ${GOAL_LABELS[knownProfile.goal as keyof typeof GOAL_LABELS] ?? "Dengeli"}`
    : undefined;

  // Gün | Hafta ve gezinme hedefler kuruluyken görünür (boş durumda gezilecek kayıt yok).
  const segment = knownProfile ? (
    // Segmentte başlayan yatay kaydırma gün/hafta değiştirmez (segmentin kendisi kaydırılıyor sanılabilir).
    <div ref={segmentRef} data-swipe-ignore="" className={styles.viewSegment}>
      <SegmentedControl label="Görünüm" options={viewOptions} value={view} onChange={changeView} surface="glass" />
    </div>
  ) : null;
  const nav = !knownProfile ? null : view === "week" ? (
    <NutritionWeekNav weekStart={weekStart} todayKey={todayKey} onSelect={changeWeek} />
  ) : (
    <NutritionDayNav dayKey={dayKey} todayKey={todayKey} onSelect={changeDay} />
  );
  // Hedef satırındaki düzenle kalemi yalnız hedefler paneli bağlıyken (gün görünümü, profil okunmuş) verilir.
  const renderHeader = (onEditGoals?: () => void) => (
    <Header
      subtitle={subtitle}
      segment={segment}
      nav={nav}
      gesture={knownProfile ? swipe : undefined}
      onEditGoals={onEditGoals}
      placeholder={loading && !knownProfile}
    />
  );
  const header = renderHeader();

  // Öğün ekleme paneli seçili gün okunurken de bağlı kalır: key ile her durumda aynı bileşen eşlenir; kaydedilmemiş
  // taslak gün değişince kaybolmaz ve "+" yükleme sırasında da çalışır. Kayıt seçili güne yazılır. Panel kapalıyken
  // taslak "Öğün ekle" bölümünde hap olarak görünür (onDraftChange).
  const mealAddSheet = knownProfile ? (
    <MealAddSheet
      key="meal-add"
      request={addRequest}
      dayKey={dayKey}
      dayHint={dayKey === todayKey ? null : `${nutritionDayLabel(dayKey, todayKey).title} için ekleniyor`}
      voiceAvailable={voiceAvailable}
      onClose={() => setAddRequest((current) => ({ ...current, open: false }))}
      onSaveEntries={saveEntries}
      onDraftChange={setMealDraft}
      onDone={(message) => {
        setAddRequest((current) => ({ ...current, open: false }));
        showMealAddedToast(message);
      }}
    />
  ) : null;

  // Kilo geçmişi paneli iki görünümde de aynı: kilo kartına dokununca açılır. Kayıt yokken "Kilo ekle" kilo panelini
  // açar (gün görünümünde seçili güne, hafta görünümünde bugüne yazar).
  const historySheet = knownProfile ? (
    <WeightHistorySheet
      open={historyOpen}
      onClose={() => setHistoryOpen(false)}
      logs={weightHistory.logs}
      loading={weightHistory.loading}
      error={weightHistory.error}
      onRetry={() => void weightHistory.reload()}
      goal={knownProfile.goal}
      todayKey={todayKey}
      onSave={saveHistoryWeight}
      onDelete={deleteHistoryWeight}
      onAdd={() => {
        setHistoryOpen(false);
        setWeightOpen(true);
      }}
    />
  ) : null;

  // Hafta görünümü: kalori ve kilo kartları (hedefler son okunan profilden). Öğün ekleme paneli bağlı kalır (taslak
  // korunur); öğün ve kilo eklemesi bugüne yazar.
  if (view === "week") {
    return (
      <main aria-labelledby={titleId} data-mood="nutrition" className={cn("lm-ambient", styles.page)}>
        {header}
        {knownProfile ? (
          <NutritionWeekView
            week={weekData}
            todayKey={todayKey}
            kcalTarget={knownProfile.kcal_target}
            goal={knownProfile.goal}
            onOpenDay={openDayFromWeek}
            onAddMeal={openTodayMealAdd}
            onAddWeight={(startKg) => {
              setWeekWeightStartKg(startKg ?? (day?.latest_weight ? Number(day.latest_weight.weight_kg) : null));
              setWeightOpen(true);
            }}
            onOpenWeightHistory={() => setHistoryOpen(true)}
          />
        ) : day ? (
          <EmptyState onSetup={() => openIntro("nutrition")} />
        ) : loading ? (
          <WeekLoadingState />
        ) : (
          <ErrorState message={error} onRetry={retry} retrying={retrying} />
        )}
        {mealAddSheet}
        {knownProfile ? (
          <WeightSheet
            open={weightOpen}
            initialKg={weekWeightStartKg}
            referenceKg={weightTrendForDay(week, todayKey).referenceKg}
            goal={knownProfile.goal}
            todayKey={todayKey}
            onClose={() => setWeightOpen(false)}
            onSave={saveWeightToday}
          />
        ) : null}
        {historySheet}
      </main>
    );
  }

  if (!day) {
    return (
      <main aria-labelledby={titleId} data-mood="nutrition" className={cn("lm-ambient", styles.page)}>
        {header}
        {loading ? <LoadingState /> : <ErrorState message={error} onRetry={retry} retrying={retrying} />}
        {mealAddSheet}
      </main>
    );
  }

  if (!profile) {
    return (
      <main aria-labelledby={titleId} data-mood="nutrition" className={cn("lm-ambient", styles.page)}>
        {header}
        <EmptyState onSetup={() => openIntro("nutrition")} />
      </main>
    );
  }

  // Kilo kartı seçili günün son kilosunu (o güne kadarki) ve 7 gün penceresinin o güne kadarki eğilimini gösterir.
  // "Son kayıt" notu bugüne göredir: geçmiş günde gösterilen kaydın tarihini söyler.
  const { trend, referenceKg: weightReference } = weightTrendForDay(week, shownKey);
  const latestWeight = day.latest_weight ? { logged_on: day.latest_weight.logged_on, weight_kg: Number(day.latest_weight.weight_kg) } : null;
  const weightStart = day.weight_kg !== null ? Number(day.weight_kg) : latestWeight?.weight_kg ?? null;
  // Hedef önerisi güncel kiloyla hesaplanır: geçmiş günde son 7 günün son kaydı (yoksa o güne kadarki son kilo).
  const currentWeightKg =
    shownKey === todayKey
      ? latestWeight?.weight_kg ?? null
      : weightTrendForDay(week, todayKey).trend.points.at(-1)?.kg ?? latestWeight?.weight_kg ?? null;

  return (
    <main aria-labelledby={titleId} data-mood="nutrition" className={cn("lm-ambient", styles.page)}>
      {renderHeader(() => setGoalsOpen(true))}

      {/* Haftalık özet hiç yoksa hata "Son 7 gün" kartında gösterilir; üstte ikinci kez yazılmaz. */}
      {error && !(error === NUTRITION_WEEK_ERROR && week === null) ? (
        // Yenileme okunamadı (eldeki veri gösterilmeye devam eder): satır düzeyi kompakt not.
        <ErrorNotice compact title={error} onRetry={retry} retrying={retrying} radius={20} />
      ) : null}

      <div
        className={cn(styles.grid, stale && styles.dayStale)}
        inert={stale}
        aria-busy={stale || undefined}
      >
        <KcalSummaryCard
          className={styles.kcal}
          totals={day.totals}
          profile={profile}
          onEditGoals={() => setGoalsOpen(true)}
        />

        <div className={cn(styles.col, "flex flex-col gap-d-14")}>
          <MealAddMethods
            voiceAvailable={voiceAvailable}
            onOpen={(method) => openMealAdd(undefined, method)}
            draft={addRequest.open ? null : mealDraft}
            onResumeDraft={() => openMealAdd()}
          />
          <MealRows
            dayKey={shownKey}
            entries={day.entries}
            meals={day.meals}
            onOpenMeal={(meal) => setDetail({ open: true, meal })}
            onAddToMeal={(meal) => openMealAdd(meal)}
          />
        </div>

        <div className={styles.side}>
          <WaterGlassCard
            waterMl={water.waterMl}
            targetMl={profile.water_ml_target}
            canUndo={water.canUndo}
            pendingMl={water.pendingMl}
            onAdd={() => water.add(WATER_STEP_ML)}
            onUndo={water.undo}
          />
          <WeightTrendCard
            latestWeight={latestWeight}
            todayKey={todayKey}
            trend={week ? trend : null}
            goal={profile.goal}
            onOpen={() => setWeightOpen(true)}
            onOpenHistory={() => setHistoryOpen(true)}
          />
        </div>

        <div className={styles.week}>
          <WeeklyKcalCard
            week={week}
            kcalTarget={profile.kcal_target}
            todayKey={todayKey}
            selectedKey={dayKey}
            onRetry={() => void reload()}
          />
        </div>
      </div>

      {mealAddSheet}
      <MealDetailSheet
        open={detail.open}
        meal={detail.meal}
        dayKey={shownKey}
        todayKey={todayKey}
        entries={day.entries}
        onClose={() => setDetail((current) => ({ ...current, open: false }))}
        onAddToMeal={(meal) => openMealAdd(meal)}
        onUpdate={updateEntry}
        onDelete={deleteEntry}
        onRepeatToday={repeatToToday}
        onSaveMeal={saveMealAsFavorite}
      />
      <GoalsSheet
        open={goalsOpen}
        profile={profile}
        latestWeightKg={currentWeightKg}
        todayKey={todayKey}
        onClose={() => setGoalsOpen(false)}
        onSave={saveGoals}
        onEditProfile={openProfileEdit}
      />
      <WeightSheet
        open={weightOpen}
        initialKg={weightStart}
        referenceKg={weightReference}
        goal={profile.goal}
        todayKey={dayKey}
        dayTitle={nutritionDayLabel(dayKey, todayKey).title}
        onClose={() => setWeightOpen(false)}
        onSave={saveWeight}
      />
      {historySheet}
    </main>
  );
}
