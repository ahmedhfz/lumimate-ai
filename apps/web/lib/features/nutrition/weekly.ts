import { addDaysToDateKey, isTaskDateKey, type NutritionGoal, type NutritionWeekDay, type TaskDateKey } from "@lumimate/shared";
import { getWeekStartDateKey } from "../date/range.ts";
import { roundTo } from "./calculations.ts";
import { formatDateKey } from "./labels.ts";
import { NUTRITION_PAST_DAYS, daysBeforeToday, formatInteger, weightDiffTone } from "./view-model.ts";

// Beslenme'nin haftalık görünümünün saf hesapları: hafta seçimi (Pazartesi–Pazar takvim haftası, anahtarlar İstanbul
// günü "YYYY-MM-DD"), URL, haftalık kalori özeti ve haftalık ortalama kilo eğilimi. Tarayıcıya ve veritabanına dokunmaz;
// birim testleri tests/unit/nutrition-weekly.test.mjs içindedir.

/** Bu haftadan en çok kaç hafta geriye gidilir. */
export const NUTRITION_PAST_WEEKS = 52;
/** Kilo eğilim grafiğindeki hafta sayısı. */
export const WEIGHT_TREND_WEEKS = 12;

const MONTH_SHORT = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
const NBSP = " ";

// ---------- Hafta seçimi --------------------------------------------------------------------------------

/** Günün haftasının Pazartesi'si. */
export function nutritionWeekStart(dateKey: string): TaskDateKey {
  return getWeekStartDateKey(dateKey);
}

/** Haftanın yedi günü, Pazartesi'den Pazar'a. */
export function nutritionWeekDays(weekStart: string): TaskDateKey[] {
  const start = nutritionWeekStart(weekStart);
  return Array.from({ length: 7 }, (_, index) => addDaysToDateKey(start, index));
}

/** Haftanın Pazar'ı (get_nutrition_week'in p_end_date'i). */
export function nutritionWeekEnd(weekStart: string): TaskDateKey {
  return addDaysToDateKey(nutritionWeekStart(weekStart), 6);
}

/** Haftanın bugünün haftasından kaç hafta önce olduğu: bu hafta 0, geçen hafta 1 (ileri hafta negatif). */
export function weeksBeforeCurrent(weekStart: string, todayKey: string) {
  return Math.round(daysBeforeToday(nutritionWeekStart(weekStart), nutritionWeekStart(todayKey)) / 7);
}

/** Seçilebilir hafta bu hafta ya da en çok 52 hafta öncesidir; dışındaki hafta en yakın sınıra oturur. */
export function clampNutritionWeek(dateKey: string, todayKey: string): TaskDateKey {
  const current = nutritionWeekStart(todayKey);
  const back = weeksBeforeCurrent(dateKey, todayKey);
  if (back <= 0) return current;
  if (back > NUTRITION_PAST_WEEKS) return addDaysToDateKey(current, -7 * NUTRITION_PAST_WEEKS);
  return nutritionWeekStart(dateKey);
}

/** Önceki (−1) ya da sonraki (+1) hafta, sınırlara oturtulmuş. */
export function shiftNutritionWeek(weekStart: string, amount: number, todayKey: string) {
  return clampNutritionWeek(addDaysToDateKey(nutritionWeekStart(weekStart), amount * 7), todayKey);
}

/** Hafta gezinmesi: bu hafta mı; geri (52 hafta sınırına kadar) ve ileri (bu haftaya kadar) gidilebilir mi. */
export function nutritionWeekNav(weekStart: string, todayKey: string) {
  const back = weeksBeforeCurrent(weekStart, todayKey);
  return { isCurrent: back <= 0, canGoBack: back < NUTRITION_PAST_WEEKS, canGoForward: back > 0 };
}

// ---------- Etiketler -----------------------------------------------------------------------------------

function dateParts(dateKey: string) {
  const [year, month, day] = dateKey.split("-").map(Number);
  return { year, month: month - 1, day };
}

/** Kısa tarih: "27 Eki" (gün ve ay bölünmez). */
export function formatShortDate(dateKey: string) {
  const { month, day } = dateParts(dateKey);
  return `${day}${NBSP}${MONTH_SHORT[month]}`;
}

/** Kısa ay adı: "Eki". */
export function formatShortMonth(dateKey: string) {
  return MONTH_SHORT[dateParts(dateKey).month];
}

/**
 * Başlıktaki aralık: "27 Eki – 2 Kas", aynı ayda "2 – 8 Kas". Yıl yazılmaz: ileri hafta seçilemediği ve geriye en çok
 * 52 hafta gidildiği için gün-ay aralığı penceresinde tektir (yıl ekran okuyucu metninde, `nutritionWeekLabel`).
 * Satır yalnız tirenin yanından kırılır.
 */
export function formatWeekRange(weekStart: string) {
  const start = dateParts(nutritionWeekStart(weekStart));
  const end = formatShortDate(nutritionWeekEnd(weekStart));
  if (start.month === dateParts(nutritionWeekEnd(weekStart)).month) return `${start.day}${NBSP}– ${end}`;
  return `${formatShortDate(nutritionWeekStart(weekStart))} – ${end}`;
}

/** Uzun aralık (ekran okuyucu): "27 Ekim – 2 Kasım", "2 – 8 Kasım"; bu yıl değilse yıl eklenir. */
export function formatWeekRangeLong(weekStart: string, todayKey: string) {
  const startKey = nutritionWeekStart(weekStart);
  const endKey = nutritionWeekEnd(weekStart);
  const withYear = (key: string) => `${formatDateKey(key)} ${key.slice(0, 4)}`;
  if (startKey.slice(0, 4) !== endKey.slice(0, 4)) return `${withYear(startKey)} – ${withYear(endKey)}`;
  const end = endKey.slice(0, 4) === todayKey.slice(0, 4) ? formatDateKey(endKey) : withYear(endKey);
  if (startKey.slice(5, 7) === endKey.slice(5, 7)) return `${dateParts(startKey).day} – ${end}`;
  return `${formatDateKey(startKey)} – ${end}`;
}

/** Başlıktaki hafta: "Bu hafta" ya da "27 Eki – 2 Kas"; `spoken` tarihi ve kaç hafta önce olduğunu uzun yazar. */
export function nutritionWeekLabel(weekStart: string, todayKey: string) {
  const back = weeksBeforeCurrent(weekStart, todayKey);
  const long = formatWeekRangeLong(weekStart, todayKey);
  if (back <= 0) return { title: "Bu hafta", spoken: `Bu hafta, ${long}` };
  return { title: formatWeekRange(weekStart), spoken: `${long}, ${back === 1 ? "geçen hafta" : `${back} hafta önce`}` };
}

// ---------- URL -----------------------------------------------------------------------------------------

export type NutritionView = "day" | "week";

/**
 * URL'deki görünüm: `?view=week` hafta görünümü, `&week=YYYY-MM-DD` bu haftadan başka hafta (haftanın herhangi bir
 * günü kabul edilir, Pazartesi'ye ve sınırlara oturur). Geçersiz değer varsayılana döner: gün görünümü, bu hafta.
 */
export function parseNutritionView(params: { get(name: string): string | null }, todayKey: string) {
  const view: NutritionView = params.get("view") === "week" ? "week" : "day";
  const raw = params.get("week");
  const weekStart = raw && isTaskDateKey(raw) ? clampNutritionWeek(raw, todayKey) : nutritionWeekStart(todayKey);
  return { view, weekStart };
}

/** Görünümün URL sorgusu ("" ya da "?view=week…"); diğer parametreler korunur. */
export function nutritionViewSearch(search: string, view: NutritionView, weekStart: string, todayKey: string) {
  const params = new URLSearchParams(search);
  params.delete("view");
  params.delete("week");
  if (view === "week") {
    params.set("view", "week");
    const start = clampNutritionWeek(weekStart, todayKey);
    if (start !== nutritionWeekStart(todayKey)) params.set("week", start);
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

// ---------- Kalori --------------------------------------------------------------------------------------

type WeekKcalInput = Pick<NutritionWeekDay, "day" | "kcal" | "entry_count">;

export type DiffTone = "good" | "warn" | "neutral";

export type WeekKcalDay = {
  day: TaskDateKey;
  kcal: number;
  /** Kayıt girilmiş gün (bugün ve öncesi). */
  logged: boolean;
  isToday: boolean;
  /** Bugünden sonraki gün: hesaba girmez, çubuğu boş ve kesik kenarlıdır. */
  isFuture: boolean;
  over: boolean;
  heightPct: number;
  /** Gün görünümünde açılabilir: gelecek değil ve gün gezinmesinin sınırında (30 gün). */
  canOpen: boolean;
};

export type WeekKcalSummary = {
  days: WeekKcalDay[];
  /** Haftanın bugüne kadarki gün sayısı (geçmiş haftada 7): kayıt istikrarının paydası. */
  elapsedDays: number;
  /** Kayıt girilen gün sayısı (bugün dahil): kayıt istikrarının payı. */
  loggedDays: number;
  /** Ortalamaya giren gün sayısı: kayıtlı ve tamamlanmış (bugün değil) günler. */
  averagedDays: number;
  /** İçinde bulunulan hafta: bugün ortalamaya ve hedef farkına girmez (ekranda "bugün hariç"). */
  excludesToday: boolean;
  /** Kayıtlı tamamlanmış günlerin ortalaması (kcal/gün); böyle gün yoksa null. */
  averageKcal: number | null;
  target: number | null;
  /** Hedef çizgisinin çubuk yüksekliğindeki yeri (%); hedef yoksa null. */
  targetPct: number | null;
  /** Günlük ortalama − hedef (negatif: açık). */
  avgDiff: number | null;
  /** Ortalamaya giren günlerde hedefe göre toplam açık (negatif) ya da fazla. */
  totalDiff: number | null;
  tone: DiffTone;
};

/** Hedefe "yakın" sayılan günlük fark: hedefin %5'i, en az 50 kcal. */
export function kcalTolerance(kcalTarget: number) {
  return Math.max(50, Math.round(kcalTarget * 0.05));
}

/**
 * Günlük ortalama farkın tonu, hedefe göre (`weightDiffTone` benzeri). Hedef kalori planlı açığı/fazlayı zaten içerir
 * (kilo ver −500, al +300): kilo vermede hedefte ya da altında kalmak iyi, üstü dikkat; kilo almada tersi; korumada
 * hedefe yakınlık (tolerans içinde) iyi, iki yönde uzaklaşmak dikkat. Hedef türü bilinmiyorsa nötr.
 */
export function kcalDiffTone(avgDiff: number, goal: NutritionGoal | string | null | undefined, kcalTarget: number): DiffTone {
  const tolerance = kcalTolerance(kcalTarget);
  if (goal === "lose") return avgDiff <= tolerance ? "good" : "warn";
  if (goal === "gain") return avgDiff >= -tolerance ? "good" : "warn";
  if (goal === "maintain") return Math.abs(avgDiff) <= tolerance ? "good" : "warn";
  return "neutral";
}

/** Kalori farkı metni: "264 kcal açık", "1.320 kcal fazla", sıfırsa "Hedefte". */
export function formatKcalDiff(diff: number) {
  const rounded = Math.round(diff);
  if (rounded === 0) return "Hedefte";
  return `${formatInteger(Math.abs(rounded))} kcal ${rounded < 0 ? "açık" : "fazla"}`;
}

/**
 * Haftanın kalori özeti (`get_nutrition_week` satırlarından; eksik gün kayıtsız sayılır). Yalnız bugün ve öncesi
 * çizilir: içinde bulunulan haftada gelecek günler (yarına girilmiş kayıt olsa da) boş kalır. Ortalama ve hedef farkı
 * yalnız kayıt girilen tamamlanmış günlerden: bugün henüz bitmediği için (yarım gün ortalamayı düşürür, açığı
 * büyütürdü) çubuğu ve kayıt istikrarında yeri kalır ama ortalamaya girmez. Çubuk ölçeği hedefin ve en yüksek günün
 * %8 üstü.
 */
export function buildWeekKcal(
  week: readonly WeekKcalInput[],
  {
    weekStart,
    todayKey,
    kcalTarget,
    goal,
  }: { weekStart: string; todayKey: string; kcalTarget: number | null | undefined; goal: NutritionGoal | string | null | undefined },
): WeekKcalSummary {
  const byDay = new Map(week.map((row) => [row.day, row]));
  const target = kcalTarget && kcalTarget > 0 ? kcalTarget : null;
  const base = nutritionWeekDays(weekStart).map((day) => {
    const row = byDay.get(day);
    const isFuture = day > todayKey;
    const logged = !isFuture && Number(row?.entry_count ?? 0) > 0;
    return { day, kcal: logged ? Number(row?.kcal ?? 0) : 0, logged, isFuture, isToday: day === todayKey };
  });
  const logged = base.filter((day) => day.logged);
  const scale = Math.max(target ?? 0, ...logged.map((day) => day.kcal), 1) * 1.08;
  const days = base.map((day) => ({
    ...day,
    over: target !== null && day.logged && day.kcal > target,
    heightPct: day.logged ? Math.max(4, Math.min(100, (day.kcal / scale) * 100)) : 0,
    canOpen: !day.isFuture && daysBeforeToday(day.day, todayKey) <= NUTRITION_PAST_DAYS,
  }));
  const completed = logged.filter((day) => !day.isToday);
  const sum = completed.reduce((total, day) => total + day.kcal, 0);
  const averageKcal = completed.length ? Math.round(sum / completed.length) : null;
  const avgDiff = target !== null && averageKcal !== null ? averageKcal - target : null;

  return {
    days,
    elapsedDays: base.filter((day) => !day.isFuture).length,
    loggedDays: logged.length,
    averagedDays: completed.length,
    excludesToday: base.some((day) => day.isToday),
    averageKcal,
    target,
    targetPct: target !== null ? roundTo((target / scale) * 100, 1) : null,
    avgDiff,
    totalDiff: target !== null && completed.length ? Math.round(sum - target * completed.length) : null,
    tone: avgDiff !== null && target !== null ? kcalDiffTone(avgDiff, goal, target) : "neutral",
  };
}

// ---------- Kilo ----------------------------------------------------------------------------------------

export type WeightLogPoint = { logged_on: string; weight_kg: number | string };

export type WeeklyWeight = {
  weekStart: TaskDateKey;
  /** Haftadaki kayıtların ortalaması (tek ondalık); kayıt yoksa null. */
  averageKg: number | null;
  count: number;
};

/**
 * Eğilim grafiğinin 12 haftası (eskiden yeniye). Seçili hafta son 12 haftadaysa pencere bu haftada biter (gezinirken
 * vurgu grafikte kayar); daha eski haftada pencere seçili haftada biter.
 */
export function weightTrendWeeks(weekStart: string, todayKey: string): TaskDateKey[] {
  const selected = clampNutritionWeek(weekStart, todayKey);
  const end = weeksBeforeCurrent(selected, todayKey) < WEIGHT_TREND_WEEKS ? nutritionWeekStart(todayKey) : selected;
  return Array.from({ length: WEIGHT_TREND_WEEKS }, (_, index) => addDaysToDateKey(end, (index - (WEIGHT_TREND_WEEKS - 1)) * 7));
}

/**
 * `weight_logs` okumasının aralığı: grafiğin haftaları ve bir hafta öncesi (seçili hafta pencerenin ilk haftasıysa önceki
 * haftayla fark için).
 */
export function weightTrendRange(weekStart: string, todayKey: string) {
  const weeks = weightTrendWeeks(weekStart, todayKey);
  return { weeks, from: addDaysToDateKey(weeks[0], -7), to: nutritionWeekEnd(weeks[weeks.length - 1]) };
}

/** Kayıtları haftalara toplar (kayıt başına bir değer; gün başına tek kilo kaydı vardır). */
export function weeklyWeightAverages(logs: readonly WeightLogPoint[], weekStarts: readonly string[]): WeeklyWeight[] {
  const buckets = new Map<string, number[]>(weekStarts.map((weekStart) => [weekStart, []]));
  for (const log of logs) {
    const kg = Number(log.weight_kg);
    if (!Number.isFinite(kg) || !isTaskDateKey(log.logged_on)) continue;
    buckets.get(nutritionWeekStart(log.logged_on))?.push(kg);
  }
  return weekStarts.map((weekStart) => {
    const values = buckets.get(weekStart) ?? [];
    return {
      weekStart: weekStart as TaskDateKey,
      count: values.length,
      averageKg: values.length ? roundTo(values.reduce((total, value) => total + value, 0) / values.length, 1) : null,
    };
  });
}

export type WeekWeightSummary = {
  /** Grafiğin 12 haftası. */
  weeks: WeeklyWeight[];
  selectedIndex: number;
  selected: WeeklyWeight;
  previous: WeeklyWeight;
  /** Seçili haftanın ortalaması − önceki haftanınki (iki haftada da kayıt varsa). */
  diffKg: number | null;
  tone: DiffTone;
  /** Aralıktaki en son kilo (kilo ekleme panelinin başlangıç değeri); yoksa null. */
  latestKg: number | null;
};

/**
 * Seçili haftanın ortalama kilosu, önceki haftaya göre fark (rengi hedefe göre, `weightDiffTone`) ve 12 haftalık eğilim.
 * Bugünden sonraki kayıtlar sayılmaz. Farklar gösterilen (tek ondalık) ortalamalardan hesaplanır.
 */
export function buildWeekWeight(
  logs: readonly WeightLogPoint[],
  { weekStart, todayKey, goal }: { weekStart: string; todayKey: string; goal: NutritionGoal | string | null | undefined },
): WeekWeightSummary {
  const selectedStart = clampNutritionWeek(weekStart, todayKey);
  const weekStarts = weightTrendWeeks(selectedStart, todayKey);
  const past = logs.filter((log) => log.logged_on <= todayKey);
  const [previous, ...weeks] = weeklyWeightAverages(past, [addDaysToDateKey(selectedStart, -7), ...weekStarts]);
  const selectedIndex = weekStarts.indexOf(selectedStart);
  const selected = weeks[selectedIndex];
  const diffKg =
    selected.averageKg !== null && previous.averageKg !== null ? roundTo(selected.averageKg - previous.averageKg, 1) : null;
  const latest = past.reduce<WeightLogPoint | null>(
    (found, log) => (Number.isFinite(Number(log.weight_kg)) && (!found || log.logged_on > found.logged_on) ? log : found),
    null,
  );

  return {
    weeks,
    selectedIndex,
    selected,
    previous,
    diffKg,
    tone: diffKg === null ? "neutral" : weightDiffTone(diffKg, goal),
    latestKg: latest ? Number(latest.weight_kg) : null,
  };
}

export type WeightChartPoint = { index: number; kg: number; x: number; y: number };

/**
 * Haftalık kilo grafiği (0–100 koordinat; x hafta yuvasının ortası, y yukarıdan aşağı). Ölçek en az 1 kg aralıklı ve
 * veriye ortalı; üstte ve altta pay kalır. Kayıtsız hafta nokta almaz ve çizgiyi böler (ara değer çizilmez): çizgi
 * yalnız ardışık kayıtlı haftaları birleştirir (`segments`, en az iki nokta).
 */
export function weeklyWeightChart(weeks: readonly WeeklyWeight[], { top = 14, bottom = 14 }: { top?: number; bottom?: number } = {}) {
  const values = weeks.flatMap((week) => (week.averageKg === null ? [] : [week.averageKg]));
  if (values.length === 0) return { points: [] as WeightChartPoint[], segments: [] as WeightChartPoint[][] };
  const hi = Math.max(...values);
  const lo = Math.min(...values);
  const range = Math.max(1, hi - lo);
  const upper = hi + (range - (hi - lo)) / 2;
  const points: WeightChartPoint[] = weeks.flatMap((week, index) =>
    week.averageKg === null
      ? []
      : [
          {
            index,
            kg: week.averageKg,
            x: roundTo(((index + 0.5) / weeks.length) * 100, 2),
            y: roundTo(top + ((upper - week.averageKg) / range) * (100 - top - bottom), 2),
          },
        ],
  );
  const runs: WeightChartPoint[][] = [];
  for (const point of points) {
    const run = runs[runs.length - 1];
    if (run && run[run.length - 1].index === point.index - 1) run.push(point);
    else runs.push([point]);
  }
  return { points, segments: runs.filter((run) => run.length > 1) };
}
