import { addDaysToDateKey, isTaskDateKey, type TaskDateKey } from "@lumimate/shared";
import { pickBestDay } from "../analytics/best-day.ts";
import { roundTo } from "../nutrition/calculations.ts";
import { buildWeekKcal, kcalTolerance, weeklyWeightAverages, type DiffTone } from "../nutrition/weekly.ts";
import { weightDiffTone } from "../nutrition/view-model.ts";

// Haftalık değerlendirmenin sayıları. Kaynak `get_weekly_review` RPC'sidir (haftanın ve önceki haftanın 14 günlük
// toplamları); türetilen her sayı (oranlar, ortalamalar, farklar) burada, tek yerde hesaplanır. Aynı modül hem ekranı
// (tarayıcı) hem modele giden girdiyi (route, sunucu) üretir: ikisi aynı veriden aynı sayıları görür ve modelin metnindeki
// her sayı bu girdiden gelmek zorundadır (lib/ai/weekly-review.ts). Tarayıcıya ve veritabanına dokunmaz; birim testleri
// tests/unit/weekly-review-model.test.mjs içindedir.

export const WEEKLY_REVIEW_TOPICS = ["tasks", "nutrition", "water", "weight", "general"] as const;
export type WeeklyReviewTopic = (typeof WEEKLY_REVIEW_TOPICS)[number];
export type WeeklyReviewObservation = { topic: WeeklyReviewTopic; text: string };

/** Veritabanı sınırı (`weekly_reviews` check'leri): gözlem ve öneri en çok 280 karakter, en çok 3 gözlem. */
export const WEEKLY_REVIEW_TEXT_MAX = 280;
export const WEEKLY_REVIEW_OBSERVATIONS_MAX = 3;

export type WeeklyReviewDayRow = {
  day: TaskDateKey;
  tasksTotal: number;
  tasksDone: number;
  mealEntries: number;
  kcal: number;
  proteinG: number;
  waterMl: number;
  weightKg: number | null;
};

export type NutritionTargets = {
  goal: string | null;
  kcalTarget: number | null;
  proteinTargetG: number | null;
  waterTargetMl: number | null;
};

export type StoredWeeklyReview = {
  generationCount: number;
  /** Saklı metin; hak alınmış ama metin yazılamamışsa (üretim düştü) null. */
  observations: WeeklyReviewObservation[] | null;
  suggestion: string | null;
  inputHash: string | null;
  generatedAt: string | null;
};

export type WeeklyReviewPayload = {
  weekStart: TaskDateKey;
  /** Sunucunun İstanbul günü (hafta sürüyor mu kararı bundan; tarayıcı ve route aynı girdiyi üretsin diye). */
  today: TaskDateKey;
  /** Önceki haftanın Pazartesi'sinden bu haftanın Pazar'ına 14 gün. */
  days: WeeklyReviewDayRow[];
  streakDays: number;
  nutrition: NutritionTargets | null;
  review: StoredWeeklyReview | null;
  generationLimit: number;
};

// ---------- RPC cevabı ----------------------------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function count(value: unknown): number | null {
  const number = typeof value === "string" ? Number(value) : value;
  return typeof number === "number" && Number.isFinite(number) && number >= 0 ? number : null;
}

function positiveOrNull(value: unknown): number | null {
  const number = count(value);
  return number !== null && number > 0 ? number : null;
}

export function isWeeklyReviewTopic(value: unknown): value is WeeklyReviewTopic {
  return typeof value === "string" && (WEEKLY_REVIEW_TOPICS as readonly string[]).includes(value);
}

/** Saklı gözlemler: geçersiz öğe varsa metin yok sayılır (yarım metin gösterilmez). */
export function parseObservations(value: unknown): WeeklyReviewObservation[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > WEEKLY_REVIEW_OBSERVATIONS_MAX) return null;
  const observations: WeeklyReviewObservation[] = [];
  for (const item of value) {
    if (!isRecord(item) || !isWeeklyReviewTopic(item.topic) || typeof item.text !== "string" || !item.text.trim()) return null;
    observations.push({ topic: item.topic, text: item.text.trim() });
  }
  return observations;
}

function parseDay(value: unknown, expected: TaskDateKey): WeeklyReviewDayRow | null {
  if (!isRecord(value) || value.day !== expected) return null;
  const tasksTotal = count(value.tasks_total);
  const tasksDone = count(value.tasks_done);
  const mealEntries = count(value.meal_entries);
  const kcal = count(value.kcal);
  const proteinG = count(value.protein_g);
  const waterMl = count(value.water_ml);
  if ([tasksTotal, tasksDone, mealEntries, kcal, proteinG, waterMl].some((field) => field === null)) return null;
  return {
    day: expected,
    tasksTotal: tasksTotal!,
    // Tamamlanan planlanandan fazla görünmesin (aynı günün alt kümesi; yine de savunmacı).
    tasksDone: Math.min(tasksDone!, tasksTotal!),
    mealEntries: mealEntries!,
    kcal: Math.round(kcal!),
    proteinG: proteinG!,
    waterMl: Math.round(waterMl!),
    weightKg: positiveOrNull(value.weight_kg),
  };
}

/** `get_weekly_review` cevabını doğrular; biçim bozuksa null (ekran "yüklenemedi" der, sayı uydurulmaz). */
export function parseWeeklyReviewPayload(value: unknown): WeeklyReviewPayload | null {
  if (!isRecord(value)) return null;
  const { week_start: weekStart, today } = value;
  if (typeof weekStart !== "string" || !isTaskDateKey(weekStart) || typeof today !== "string" || !isTaskDateKey(today)) return null;
  if (!Array.isArray(value.days) || value.days.length !== 14) return null;

  const first = addDaysToDateKey(weekStart, -7);
  const days: WeeklyReviewDayRow[] = [];
  for (let index = 0; index < 14; index += 1) {
    const day = parseDay(value.days[index], addDaysToDateKey(first, index));
    if (!day) return null;
    days.push(day);
  }

  const streakDays = count(value.streak_days);
  const generationLimit = count(value.generation_limit);
  if (streakDays === null || generationLimit === null) return null;

  const profile = isRecord(value.nutrition_profile) ? value.nutrition_profile : null;
  const nutrition: NutritionTargets | null = profile
    ? {
        goal: typeof profile.goal === "string" ? profile.goal : null,
        kcalTarget: positiveOrNull(profile.kcal_target),
        proteinTargetG: positiveOrNull(profile.protein_g_target),
        waterTargetMl: positiveOrNull(profile.water_ml_target),
      }
    : null;

  const storedReview = isRecord(value.review) ? value.review : null;
  const review: StoredWeeklyReview | null = storedReview
    ? {
        generationCount: count(storedReview.generation_count) ?? 0,
        observations: parseObservations(storedReview.observations),
        suggestion: typeof storedReview.suggestion === "string" && storedReview.suggestion.trim() ? storedReview.suggestion.trim() : null,
        inputHash: typeof storedReview.input_hash === "string" ? storedReview.input_hash : null,
        generatedAt: typeof storedReview.generated_at === "string" ? storedReview.generated_at : null,
      }
    : null;

  return {
    weekStart,
    today,
    days,
    streakDays: Math.round(streakDays),
    nutrition,
    review,
    generationLimit: Math.round(generationLimit),
  };
}

// ---------- Haftanın sayıları ---------------------------------------------------------------------------------------

/** getUTCDay sırası (0 = Pazar). */
const WEEKDAY_LONG = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];

export function weekdayName(dateKey: string) {
  return WEEKDAY_LONG[new Date(`${dateKey}T00:00:00Z`).getUTCDay()];
}

function isWeekend(dateKey: string) {
  const day = new Date(`${dateKey}T00:00:00Z`).getUTCDay();
  return day === 0 || day === 6;
}

/** Bir alanın verisi: yok, az (yorum için zayıf) ya da yeterli. */
export type Coverage = "none" | "low" | "ok";

export type WeeklyTaskStats = {
  planned: number;
  completed: number;
  /** Tamamlanma yüzdesi (tam sayı); görev planlanmadıysa null. */
  rate: number | null;
  /** En az bir görev tamamlanan gün sayısı. */
  activeDays: number;
  /**
   * En verimli gün: en çok görev tamamlanan gün, yalnız açık ara öndeyse (pickBestDay, lib/features/analytics/best-day.ts;
   * İlerleme'yle aynı kural). Eşitlikte, tek aktif günde ya da bir görevlik farkta null: panel satırı, kural tabanlı metin
   * ve modele giden girdi o zaman bir gün söylemez.
   */
  bestDay: { day: TaskDateKey; name: string; completed: number } | null;
  /** Hafta içindeki en uzun ardışık aktif gün dizisi. */
  longestRun: number;
  /** Haftanın sonunda (hafta sürüyorsa bugün ya da dün) biten seri; haftanın öncesine uzayabilir. */
  streakDays: number;
  previous: { planned: number; completed: number; rate: number | null } | null;
  coverage: Coverage;
};

export type WeeklyNutritionStats = {
  /** Beslenme hedefi kurulmuş mu (nutrition_profiles). */
  hasProfile: boolean;
  goal: string | null;
  kcalTarget: number | null;
  /** Kayıt girilen gün (bugün dahil). */
  loggedDays: number;
  /** Ortalamaya giren gün: kayıtlı ve bitmiş (bugün değil) günler. */
  averagedDays: number;
  /** Hesaba giren günlerin sayısı (geçmiş haftada 7; Pazar günü bu haftada 6). */
  countedDays: number;
  averageKcal: number | null;
  /** Günlük ortalama − hedef (negatif: altında). */
  avgDiff: number | null;
  /** Hedefe göre konum; tolerans `kcalTolerance` (hedefin %5'i, en az 50 kcal). */
  position: "near" | "below" | "above" | null;
  /** Hedefin türüne göre ton (kilo vermede altı iyi; Beslenme'nin hafta görünümüyle aynı kural). */
  tone: DiffTone;
  weekdayAverageKcal: number | null;
  weekendAverageKcal: number | null;
  /** Hafta sonu ortalaması − hafta içi ortalaması; ikisi de varsa. */
  weekendDiff: number | null;
  proteinTargetG: number | null;
  averageProteinG: number | null;
  /** Ortalamaya giren günlerden proteini hedefe ulaşanlar. */
  proteinTargetDays: number | null;
  previous: { loggedDays: number; averageKcal: number | null } | null;
  coverage: Coverage;
};

export type WeeklyWaterStats = {
  targetMl: number | null;
  /** Su kaydı olan bitmiş gün. */
  loggedDays: number;
  averageMl: number | null;
  /** Hedefe ulaşılan bitmiş gün; hedef yoksa null. */
  targetDays: number | null;
  coverage: Coverage;
};

export type WeeklyWeightStats = {
  /** Haftanın kilo kayıtlarının ortalaması (tek ondalık). */
  averageKg: number | null;
  count: number;
  previousAverageKg: number | null;
  /** Bu haftanın ortalaması − önceki haftanınki (gösterilen ortalamalardan). */
  diffKg: number | null;
  tone: "good" | "warn" | "neutral";
};

export type WeeklyStats = {
  weekStart: TaskDateKey;
  weekEnd: TaskDateKey;
  today: TaskDateKey;
  /** Hafta bugün (Pazar) bitiyor: bugün ortalamalara girmez. */
  inProgress: boolean;
  days: (WeeklyReviewDayRow & { name: string; isToday: boolean; counted: boolean })[];
  tasks: WeeklyTaskStats;
  nutrition: WeeklyNutritionStats;
  water: WeeklyWaterStats;
  weight: WeeklyWeightStats;
  /** Haftada herhangi bir kayıt (görev, öğün, su, kilo) var mı. */
  hasAnyData: boolean;
};

function rate(completed: number, planned: number) {
  return planned > 0 ? Math.round((completed / planned) * 100) : null;
}

function average(values: readonly number[]) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

function taskCoverage(planned: number): Coverage {
  if (planned === 0) return "none";
  return planned < 3 ? "low" : "ok";
}

function dayCoverage(days: number, enough: number): Coverage {
  if (days === 0) return "none";
  return days < enough ? "low" : "ok";
}

function buildTaskStats(week: WeeklyReviewDayRow[], previousWeek: WeeklyReviewDayRow[], streakDays: number): WeeklyTaskStats {
  const planned = week.reduce((sum, day) => sum + day.tasksTotal, 0);
  const completed = week.reduce((sum, day) => sum + day.tasksDone, 0);
  const activeDays = week.filter((day) => day.tasksDone > 0).length;
  // İlerleme'nin "Son 7 gün" kartıyla aynı kural: açık ara önde gün yoksa (eşitlik, tek aktif gün, az fark) null.
  const best = pickBestDay(week, (day) => day.tasksDone);

  let longestRun = 0;
  let run = 0;
  for (const day of week) {
    run = day.tasksDone > 0 ? run + 1 : 0;
    longestRun = Math.max(longestRun, run);
  }

  const previousPlanned = previousWeek.reduce((sum, day) => sum + day.tasksTotal, 0);
  const previousCompleted = previousWeek.reduce((sum, day) => sum + day.tasksDone, 0);

  return {
    planned,
    completed,
    rate: rate(completed, planned),
    activeDays,
    bestDay: best ? { day: best.day, name: weekdayName(best.day), completed: best.tasksDone } : null,
    longestRun,
    streakDays,
    previous: previousPlanned > 0 ? { planned: previousPlanned, completed: previousCompleted, rate: rate(previousCompleted, previousPlanned) } : null,
    coverage: taskCoverage(planned),
  };
}

function toKcalRows(days: readonly WeeklyReviewDayRow[]) {
  return days.map((day) => ({ day: day.day, kcal: day.kcal, entry_count: day.mealEntries }));
}

function buildNutritionStats(
  week: WeeklyReviewDayRow[],
  previousWeek: WeeklyReviewDayRow[],
  { weekStart, today, targets }: { weekStart: TaskDateKey; today: TaskDateKey; targets: NutritionTargets | null },
): WeeklyNutritionStats {
  const goal = targets?.goal ?? null;
  // Beslenme'nin hafta görünümüyle aynı hesap (kayıtlı ve bitmiş günlerin ortalaması; bugün girmez): iki ekran aynı
  // hafta için aynı ortalamayı gösterir. Kayıtsız gün sıfır sayılmaz, eksik gün ortalamayı düşürmez.
  const kcal = buildWeekKcal(toKcalRows(week), { weekStart, todayKey: today, kcalTarget: targets?.kcalTarget, goal });
  const averaged = week.filter((day) => day.mealEntries > 0 && day.day < today);
  const counted = week.filter((day) => day.day < today);

  const weekdayDays = averaged.filter((day) => !isWeekend(day.day));
  const weekendDays = averaged.filter((day) => isWeekend(day.day));
  // Hafta içi en az 2, hafta sonu en az 1 kayıtlı gün yoksa karşılaştırma yapılmaz.
  const weekdayAverage = weekdayDays.length >= 2 ? Math.round(average(weekdayDays.map((day) => day.kcal))!) : null;
  const weekendAverage = weekendDays.length >= 1 ? Math.round(average(weekendDays.map((day) => day.kcal))!) : null;

  const proteinTarget = targets?.proteinTargetG ?? null;
  const averageProtein = average(averaged.map((day) => day.proteinG));

  const previous = buildWeekKcal(toKcalRows(previousWeek), {
    weekStart: addDaysToDateKey(weekStart, -7),
    todayKey: today,
    kcalTarget: targets?.kcalTarget,
    goal,
  });

  const target = kcal.target;
  let position: WeeklyNutritionStats["position"] = null;
  if (target !== null && kcal.avgDiff !== null) {
    const tolerance = kcalTolerance(target);
    position = Math.abs(kcal.avgDiff) <= tolerance ? "near" : kcal.avgDiff < 0 ? "below" : "above";
  }

  return {
    hasProfile: targets !== null,
    goal,
    kcalTarget: target,
    loggedDays: kcal.loggedDays,
    averagedDays: kcal.averagedDays,
    countedDays: counted.length,
    averageKcal: kcal.averageKcal,
    avgDiff: kcal.avgDiff,
    position,
    tone: kcal.tone,
    weekdayAverageKcal: weekendAverage !== null ? weekdayAverage : null,
    weekendAverageKcal: weekdayAverage !== null ? weekendAverage : null,
    weekendDiff: weekdayAverage !== null && weekendAverage !== null ? weekendAverage - weekdayAverage : null,
    proteinTargetG: proteinTarget,
    averageProteinG: averageProtein === null ? null : Math.round(averageProtein),
    proteinTargetDays: proteinTarget !== null && averaged.length ? averaged.filter((day) => day.proteinG >= proteinTarget).length : null,
    previous: previous.loggedDays > 0 ? { loggedDays: previous.loggedDays, averageKcal: previous.averageKcal } : null,
    coverage: dayCoverage(kcal.averagedDays, 4),
  };
}

function buildWaterStats(week: WeeklyReviewDayRow[], today: TaskDateKey, targetMl: number | null): WeeklyWaterStats {
  const logged = week.filter((day) => day.day < today && day.waterMl > 0);
  const averageMl = average(logged.map((day) => day.waterMl));
  return {
    targetMl,
    loggedDays: logged.length,
    averageMl: averageMl === null ? null : Math.round(averageMl),
    targetDays: targetMl !== null && logged.length ? logged.filter((day) => day.waterMl >= targetMl).length : null,
    coverage: dayCoverage(logged.length, 3),
  };
}

function buildWeightStats(week: WeeklyReviewDayRow[], previousWeek: WeeklyReviewDayRow[], weekStart: TaskDateKey, today: TaskDateKey, goal: string | null): WeeklyWeightStats {
  const logs = [...previousWeek, ...week]
    .filter((day) => day.weightKg !== null && day.day <= today)
    .map((day) => ({ logged_on: day.day, weight_kg: day.weightKg! }));
  const [previous, current] = weeklyWeightAverages(logs, [addDaysToDateKey(weekStart, -7), weekStart]);
  const diffKg = current.averageKg !== null && previous.averageKg !== null ? roundTo(current.averageKg - previous.averageKg, 1) : null;
  return {
    averageKg: current.averageKg,
    count: current.count,
    previousAverageKg: previous.averageKg,
    diffKg,
    tone: diffKg === null ? "neutral" : weightDiffTone(diffKg, goal),
  };
}

/** Haftanın bütün sayıları (ekran ve model girdisi bundan üretilir). */
export function buildWeeklyStats(payload: WeeklyReviewPayload): WeeklyStats {
  const { weekStart, today } = payload;
  const previousWeek = payload.days.slice(0, 7);
  const week = payload.days.slice(7);
  const weekEnd = addDaysToDateKey(weekStart, 6);
  const targets = payload.nutrition;

  const tasks = buildTaskStats(week, previousWeek, payload.streakDays);
  const nutrition = buildNutritionStats(week, previousWeek, { weekStart, today, targets });
  const water = buildWaterStats(week, today, targets?.waterTargetMl ?? null);
  const weight = buildWeightStats(week, previousWeek, weekStart, today, targets?.goal ?? null);

  return {
    weekStart,
    weekEnd,
    today,
    inProgress: weekEnd >= today,
    days: week.map((day) => ({ ...day, name: weekdayName(day.day), isToday: day.day === today, counted: day.day < today })),
    tasks,
    nutrition,
    water,
    weight,
    hasAnyData: tasks.planned > 0 || nutrition.loggedDays > 0 || week.some((day) => day.day <= today && day.waterMl > 0) || weight.count > 0,
  };
}

// ---------- Model girdisi ve parmak izi -----------------------------------------------------------------------------

/** Girdinin biçim sürümü: alan eklenip çıkarılırsa artırılır (saklı metinler eski sayılır, yeniden yazılır). */
export const WEEKLY_REVIEW_INPUT_VERSION = 1;

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

function litres(ml: number) {
  return roundTo(ml / 1000, 1);
}

function compact(value: Record<string, Json | undefined>): Record<string, Json> {
  return Object.fromEntries(Object.entries(value).filter(([, field]) => field !== undefined && field !== null)) as Record<string, Json>;
}

/**
 * Modele giden girdi: yalnız bu haftanın hesaplanmış sayıları (görev başlığı, öğün adı, tarih, kimlik yok). Sayılar
 * metinde aynen kullanılabilecek biçimdedir: farklar mutlak değer + yön, su litre, kilo tek ondalık, yüzdeler tam sayı.
 * Anahtar sırası sabittir (parmak izi `JSON.stringify` üzerinden alınır).
 */
export function buildWeeklyReviewInput(stats: WeeklyStats): Record<string, Json> {
  const { tasks, nutrition, water, weight } = stats;
  return {
    v: WEEKLY_REVIEW_INPUT_VERSION,
    week: compact({
      daysInWeek: 7,
      // Pazar günü açılan hafta: bugün ortalamalara girmez, görevler bugüne kadar sayılır.
      endsToday: stats.inProgress,
    }),
    tasks: compact({
      coverage: tasks.coverage,
      planned: tasks.planned,
      completed: tasks.completed,
      completionRatePercent: tasks.rate ?? undefined,
      daysWithCompletedTask: tasks.activeDays,
      bestDay: tasks.bestDay ? { weekday: tasks.bestDay.name, completed: tasks.bestDay.completed } : undefined,
      longestRunInWeekDays: tasks.longestRun > 1 ? tasks.longestRun : undefined,
      streakDaysAtWeekEnd: tasks.streakDays > 1 ? tasks.streakDays : undefined,
      previousWeek: tasks.previous
        ? compact({ planned: tasks.previous.planned, completed: tasks.previous.completed, completionRatePercent: tasks.previous.rate ?? undefined })
        : undefined,
    }),
    nutrition: compact({
      coverage: nutrition.coverage,
      hasTargets: nutrition.hasProfile,
      goal: nutrition.goal ?? undefined,
      loggedDays: nutrition.loggedDays,
      averagedDays: nutrition.averagedDays,
      countedDays: nutrition.countedDays,
      averageKcal: nutrition.averageKcal ?? undefined,
      kcalTarget: nutrition.kcalTarget ?? undefined,
      position:
        nutrition.position === "near"
          ? "near_target"
          : nutrition.position === "below"
            ? "below_target"
            : nutrition.position === "above"
              ? "above_target"
              : undefined,
      differenceFromTargetKcal: nutrition.avgDiff !== null && nutrition.position !== "near" ? Math.abs(nutrition.avgDiff) : undefined,
      fitsGoal: nutrition.tone === "good" ? true : nutrition.tone === "warn" ? false : undefined,
      weekdayAverageKcal: nutrition.weekdayAverageKcal ?? undefined,
      weekendAverageKcal: nutrition.weekendAverageKcal ?? undefined,
      weekendVsWeekday:
        nutrition.weekendDiff === null
          ? undefined
          : { direction: nutrition.weekendDiff > 0 ? "higher" : nutrition.weekendDiff < 0 ? "lower" : "same", differenceKcal: Math.abs(nutrition.weekendDiff) },
      averageProteinG: nutrition.averageProteinG ?? undefined,
      proteinTargetG: nutrition.proteinTargetG ?? undefined,
      proteinTargetReachedDays: nutrition.proteinTargetDays ?? undefined,
      previousWeek: nutrition.previous
        ? compact({ loggedDays: nutrition.previous.loggedDays, averageKcal: nutrition.previous.averageKcal ?? undefined })
        : undefined,
    }),
    water: compact({
      coverage: water.coverage,
      loggedDays: water.loggedDays,
      averageLitres: water.averageMl !== null ? litres(water.averageMl) : undefined,
      targetLitres: water.targetMl !== null ? litres(water.targetMl) : undefined,
      targetReachedDays: water.targetDays ?? undefined,
    }),
    weight: compact({
      entries: weight.count,
      averageKg: weight.averageKg ?? undefined,
      previousWeekAverageKg: weight.previousAverageKg ?? undefined,
      change:
        weight.diffKg === null
          ? undefined
          : { direction: weight.diffKg < 0 ? "down" : weight.diffKg > 0 ? "up" : "same", amountKg: Math.abs(weight.diffKg) },
    }),
  };
}

/** FNV-1a (32 bit) iki farklı tohumla; 16 hane onaltılık. Güvenlik değil, "girdi değişti mi" işaretidir. */
export function fingerprint(text: string) {
  const hash = (seed: number) => {
    let value = seed >>> 0;
    for (let index = 0; index < text.length; index += 1) {
      value ^= text.charCodeAt(index);
      value = Math.imul(value, 0x01000193) >>> 0;
    }
    return value.toString(16).padStart(8, "0");
  };
  return `${hash(0x811c9dc5)}${hash(0x2166136a)}`;
}

/** Model girdisinin parmak izi: saklı metin bu girdiden mi üretildi (değilse veri sonradan değişmiştir). */
export function weeklyReviewInputHash(input: Record<string, Json>) {
  return fingerprint(JSON.stringify(input));
}

/** Saklı metin bu haftanın şimdiki sayılarına mı ait (değilse eskidir; yeniden yazılır ya da kural tabanlı gösterilir). */
export function isStoredReviewCurrent(review: StoredWeeklyReview | null, inputHash: string) {
  return Boolean(review?.observations && review.suggestion && review.inputHash === inputHash);
}
