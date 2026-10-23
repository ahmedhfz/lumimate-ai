"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MutationResult, NutritionMeal, TaskDateKey } from "@lumimate/shared";
import { SolarIcon } from "@/components/icons/solar";
import { useShellAddAction } from "@/components/layout/shell-actions";
import { useIntroSaved, useOnboarding } from "@/components/onboarding/OnboardingContext";
import { Button, ErrorNotice, PageTitle, useLmReducedMotion, useRetry, useToast } from "@/components/ui/glass";
import { GOAL_LABELS, formatDateKey } from "@/lib/features/nutrition/labels";
import type { MealDraftValues } from "@/lib/features/nutrition/meal-draft";
import {
  addMealEntries,
  addWaterLog,
  deleteWaterLog,
  saveConfirmedMeal,
  saveNutritionProfile,
  updateMealEntry,
  upsertWeightLog,
  type ConfirmedMealItem,
  type NutritionProfileValues,
} from "@/lib/features/nutrition/services/client";
import { NUTRITION_WEEK_ERROR, useNutritionDay } from "@/lib/features/nutrition/use-nutrition-day";
import {
  buildWeightTrend,
  defaultMealForTime,
  formatInteger,
  formatKg,
  hideEntries,
  libraryFoodToMealInput,
  type LibraryFood,
} from "@/lib/features/nutrition/view-model";
import { cn } from "@/lib/utils";
import { GoalsSheet } from "./GoalsSheet";
import { KcalSummaryCard } from "./KcalSummaryCard";
import { MealAddSheet, type MealAddRequest } from "./MealAddSheet";
import { MealDetailSheet } from "./MealDetailSheet";
import { MealAddButton, MealRows } from "./MealList";
import { useDeferredMealDelete } from "./use-deferred-meal-delete";
import { useVoiceInputAvailable } from "./use-voice-input";
import { WATER_STEP_ML, WaterGlassCard, WeightTrendCard } from "./WaterWeightCards";
import { WeeklyKcalCard } from "./WeeklyKcalCard";
import { WeightSheet } from "./WeightSheet";
import styles from "./nutrition.module.css";

type MealEntry = NonNullable<ReturnType<typeof useNutritionDay>["day"]>["entries"][number];

const titleId = "nutrition-title";

function dateChipLabel(todayKey: string) {
  const weekday = new Intl.DateTimeFormat("tr-TR", { weekday: "long", timeZone: "UTC" }).format(new Date(`${todayKey}T00:00:00Z`));
  return `${weekday.charAt(0).toLocaleUpperCase("tr-TR")}${weekday.slice(1)}, ${formatDateKey(todayKey)}`;
}

function Header({ subtitle, todayKey }: { subtitle: string; todayKey: string | null }) {
  return (
    <div className={cn(styles.header, "lm-rise")}>
      <PageTitle id={titleId} title="Beslenme" subtitle={subtitle} />
      {todayKey ? (
        <span className="glass-card hidden rounded-full px-[14px] py-[9px] text-[13px] font-semibold md:inline-flex">
          {dateChipLabel(todayKey)}
        </span>
      ) : null}
    </div>
  );
}

function LoadingState() {
  return (
    <div role="status" aria-label="Beslenme verileri yükleniyor" className={cn(styles.grid, "mt-d-18 lg:mt-0")}>
      <span aria-hidden="true" className={cn(styles.kcal, "glass-card block h-[372px] animate-pulse rounded-[30px] md:h-[420px]")} />
      <span aria-hidden="true" className={cn(styles.col, "mt-d-14 flex flex-col gap-d-10 md:mt-0 md:gap-d-12")}>
        <span className="glass-control block h-16 animate-pulse rounded-[28px]" />
        {[0, 1, 2, 3].map((index) => (
          <span key={index} className="glass-card block h-[68px] animate-pulse rounded-[22px] md:h-[72px]" />
        ))}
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
      className="mt-d-18 lg:mt-0 lg:max-w-[640px]"
    />
  );
}

function EmptyState({ onSetup }: { onSetup: () => void }) {
  return (
    <section
      aria-labelledby="nutrition-empty-title"
      className="glass-card lm-rise mt-d-18 flex flex-col items-center rounded-[30px] px-d-20 py-d-24 text-center lg:mt-0 lg:max-w-[640px] lg:self-start lg:px-d-32 lg:py-d-32"
      style={{ animationDelay: "60ms" }}
    >
      <span aria-hidden="true" className="relative grid h-[132px] w-[132px] place-items-center">
        <svg viewBox="0 0 132 132" className="absolute inset-0 h-full w-full">
          <circle cx="66" cy="66" r="55" fill="none" strokeWidth="14" style={{ stroke: "var(--track)" }} />
        </svg>
        <span className="grid h-[76px] w-[76px] place-items-center rounded-full bg-lm-pri-soft text-lm-pri-text">
          <SolarIcon name="chef-hat-minimalistic" variant="duotone" size={34} />
        </span>
      </span>
      <h2 id="nutrition-empty-title" className="mt-4 text-[22px] font-[650] leading-7 tracking-[-0.02em]">
        Günlük hedeflerin henüz yok
      </h2>
      <p className="lm-sub mt-2 max-w-[420px] text-[15px] leading-[22px]">
        Boyuna, kilona, hedefine ve hareketine göre günlük kalori ve makrolarını hesaplayalım. Sonra öğünlerini, suyunu
        ve kilonu buradan takip edersin.
      </p>
      <Button className="mt-5 w-full max-w-[320px]" onClick={onSetup}>
        Hedeflerini kuralım
      </Button>
    </section>
  );
}

// Beslenme ekranı (SPEC §4, P2 Mobil-10, P3 Web-10). Veri: useNutritionDay (gün + 7 gün); bütün yazmalar RPC ile
// runMutation üzerinden yapılır ve sonrasında veri yeniden okunur. Profil yoksa hedef kurulumu Beslenme tanıtımına
// (onboarding katmanı) bırakılır; tanıtım kaydedince veri yenilenir.
export function NutritionScreen() {
  const { todayKey, day: loadedDay, week: loadedWeek, loading, error, reload, runMutation } = useNutritionDay({ includeWeek: true });
  // "Tekrar dene": okuma sürerken not ve odaktaki düğme yerinde kalır (spinner'lı).
  const { retrying, retry } = useRetry(reload);
  const { hiddenIds, deleteEntry } = useDeferredMealDelete(runMutation);
  // Silinmesi "Geri al" süresince ertelenen kalemler ekrandan (toplamlar ve haftalık çubuk dahil) çıkarılır.
  const { day, week } = useMemo(
    () => (loadedDay ? hideEntries(loadedDay, loadedWeek, hiddenIds) : { day: null, week: loadedWeek }),
    [loadedDay, loadedWeek, hiddenIds],
  );
  const { showToast } = useToast();
  const { openIntro } = useOnboarding();
  const voiceAvailable = useVoiceInputAvailable();
  const profile = day?.profile ?? null;

  const [addRequest, setAddRequest] = useState<MealAddRequest>({ open: false, meal: "breakfast", explicit: false });
  const [detail, setDetail] = useState<{ open: boolean; meal: NutritionMeal | null }>({ open: false, meal: null });
  const [goalsOpen, setGoalsOpen] = useState(false);
  const [weightOpen, setWeightOpen] = useState(false);
  const [waterBusy, setWaterBusy] = useState(false);
  const reduceMotion = useLmReducedMotion();
  const profileEditTimer = useRef<number | undefined>(undefined);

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

  const openMealAdd = useCallback((meal?: NutritionMeal) => {
    setDetail((current) => ({ ...current, open: false }));
    setAddRequest({ open: true, meal: meal ?? defaultMealForTime(), explicit: Boolean(meal) });
  }, []);

  useShellAddAction(profile ? { label: "Öğün ekle", onAdd: () => openMealAdd() } : null);

  const toastError = (result: MutationResult<unknown>) => {
    if (!result.ok) showToast({ text: result.error, kind: "info" });
  };

  const changeWater = async (action: "add" | "undo") => {
    if (!day || waterBusy) return;
    // water_logs eski → yeni sıralı; geri al son eklemeyi siler.
    const lastLogId = day.water_logs.at(-1)?.id ?? null;
    if (action === "undo" && !lastLogId) return;
    setWaterBusy(true);
    const result = await runMutation((supabase, today) =>
      action === "add" || !lastLogId ? addWaterLog(supabase, today, WATER_STEP_ML) : deleteWaterLog(supabase, lastLogId),
    );
    setWaterBusy(false);
    toastError(result);
  };

  const updateEntry = async (entry: MealEntry, values: MealDraftValues) => {
    const result = await runMutation((supabase) => updateMealEntry(supabase, entry.id, entry.eaten_on as TaskDateKey, values));
    if (result.ok) showToast({ text: "Kalem güncellendi", kind: "done" });
    return result;
  };

  const saveItems = (items: ConfirmedMealItem[], rawText: string) =>
    runMutation((supabase, today) => saveConfirmedMeal(supabase, { eatenOn: today, rawInput: rawText, items }));

  const addFood = (food: LibraryFood, meal: NutritionMeal) =>
    runMutation((supabase, today) => addMealEntries(supabase, today, [libraryFoodToMealInput(food, meal)], null));

  const saveWeight = async (weightKg: number) => {
    const result = await runMutation((supabase, today) => upsertWeightLog(supabase, today, weightKg));
    if (result.ok) {
      setWeightOpen(false);
      showToast({ text: `Kilo kaydedildi: ${formatKg(weightKg)} kg`, kind: "done" });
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

  const subtitle = profile
    ? `Hedef ${formatInteger(profile.kcal_target)} kcal · ${GOAL_LABELS[profile.goal as keyof typeof GOAL_LABELS] ?? "Dengeli"}`
    : day
      ? "Kalori, makro, su ve kilo takibi"
      : "Öğünler, su ve kilo";

  if (!day) {
    return (
      <main aria-labelledby={titleId} className={styles.page}>
        <Header subtitle={subtitle} todayKey={null} />
        {loading ? <LoadingState /> : <ErrorState message={error} onRetry={retry} retrying={retrying} />}
      </main>
    );
  }

  if (!profile) {
    return (
      <main aria-labelledby={titleId} className={styles.page}>
        <Header subtitle={subtitle} todayKey={todayKey} />
        <EmptyState onSetup={() => openIntro("nutrition")} />
      </main>
    );
  }

  const trend = buildWeightTrend(week);
  const latestWeight = day.latest_weight ? { logged_on: day.latest_weight.logged_on, weight_kg: Number(day.latest_weight.weight_kg) } : null;
  const weightStart = day.weight_kg !== null ? Number(day.weight_kg) : latestWeight?.weight_kg ?? null;
  // Haftalık fark: bugünün kaydı penceredeki tek kayıtsa referans yok.
  const weightReference = trend.points.length && !(trend.points.length === 1 && trend.points[0].index === 6) ? trend.referenceKg : null;

  return (
    <main aria-labelledby={titleId} className={styles.page}>
      <Header subtitle={subtitle} todayKey={todayKey} />

      {/* Haftalık özet hiç yoksa hata "Son 7 gün" kartında gösterilir; üstte ikinci kez yazılmaz. */}
      {error && !(error === NUTRITION_WEEK_ERROR && week === null) ? (
        // Yenileme okunamadı (eldeki veri gösterilmeye devam eder): satır düzeyi kompakt not.
        <ErrorNotice compact title={error} onRetry={retry} retrying={retrying} radius={22} className="mt-d-14 lg:mt-0" />
      ) : null}

      <div className={cn(styles.grid, "mt-d-18 lg:mt-0")}>
        <KcalSummaryCard className={styles.kcal} totals={day.totals} profile={profile} onEditGoals={() => setGoalsOpen(true)} />

        <div className={cn(styles.col, "mt-d-14 flex flex-col gap-d-16 md:mt-0 md:gap-d-12")}>
          <MealAddButton voiceAvailable={voiceAvailable} onOpen={() => openMealAdd()} />
          <MealRows
            entries={day.entries}
            meals={day.meals}
            onOpenMeal={(meal) => setDetail({ open: true, meal })}
            onAddToMeal={(meal) => openMealAdd(meal)}
          />
        </div>

        <div className={cn(styles.side, "mt-d-16 md:mt-0")}>
          <WaterGlassCard
            waterMl={day.water_ml}
            targetMl={profile.water_ml_target}
            canUndo={day.water_logs.length > 0}
            busy={waterBusy}
            onAdd={() => void changeWater("add")}
            onUndo={() => void changeWater("undo")}
          />
          <WeightTrendCard
            latestWeight={latestWeight}
            todayKey={todayKey}
            trend={week ? trend : null}
            goal={profile.goal}
            onOpen={() => setWeightOpen(true)}
          />
        </div>

        <div className={cn(styles.week, "mt-d-16 md:mt-0")}>
          <WeeklyKcalCard week={week} kcalTarget={profile.kcal_target} todayKey={todayKey} onRetry={() => void reload()} />
        </div>
      </div>

      <MealAddSheet
        request={addRequest}
        voiceAvailable={voiceAvailable}
        onClose={() => setAddRequest((current) => ({ ...current, open: false }))}
        onSaveItems={saveItems}
        onAddFood={addFood}
        onDone={(message) => {
          setAddRequest((current) => ({ ...current, open: false }));
          showToast({ text: message, kind: "done" });
        }}
      />
      <MealDetailSheet
        open={detail.open}
        meal={detail.meal}
        entries={day.entries}
        onClose={() => setDetail((current) => ({ ...current, open: false }))}
        onAddToMeal={(meal) => openMealAdd(meal)}
        onUpdate={updateEntry}
        onDelete={deleteEntry}
      />
      <GoalsSheet
        open={goalsOpen}
        profile={profile}
        latestWeightKg={latestWeight?.weight_kg ?? null}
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
        todayKey={todayKey}
        onClose={() => setWeightOpen(false)}
        onSave={saveWeight}
      />
    </main>
  );
}
