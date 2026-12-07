import { addDaysToDateKey, isTaskDateKey, type NutritionGoal, type TaskDateKey } from "@lumimate/shared";
import { withRelativeDay } from "../date/relative-day.ts";
import { roundTo } from "./calculations.ts";
import { formatDateKey } from "./labels.ts";
import { daysBeforeToday, formatSignedKg, weightDiffTone } from "./view-model.ts";
import { formatShortDate, formatShortMonth, type DiffTone } from "./weekly.ts";

// Beslenme'nin kilo geçmişi panelinin saf hesapları: kayıtların temizlenmesi, aralık seçimi (1 ay / 3 ay / Tümü),
// değişim, gerçek tarihli zaman ekseni, kilo ölçeği ve kayıt listesinin ay grupları. Tarayıcıya ve veritabanına
// dokunmaz; birim testleri tests/unit/nutrition-weight-history.test.mjs içindedir.

export type WeightLog = { day: TaskDateKey; kg: number };

/** Kilo kayıtları (`weight_logs` satırları): geçersiz satırlar ve bugünden sonrası atılır; gün başına bir kayıt, eskiden yeniye. */
export function normalizeWeightLogs(
  rows: readonly { logged_on: string; weight_kg: number | string }[],
  todayKey: string,
): WeightLog[] {
  const byDay = new Map<TaskDateKey, number>();
  for (const row of rows) {
    const kg = Number(row.weight_kg);
    if (!isTaskDateKey(row.logged_on) || !Number.isFinite(kg) || kg <= 0 || row.logged_on > todayKey) continue;
    byDay.set(row.logged_on, roundTo(kg, 1));
  }
  return [...byDay.entries()]
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([day, kg]) => ({ day, kg }));
}

// ---------- Aralık -------------------------------------------------------------------------------------

export type WeightRange = "month" | "quarter" | "all";

export const WEIGHT_RANGES = [
  { value: "month", label: "1 ay", days: 30 },
  { value: "quarter", label: "3 ay", days: 90 },
  { value: "all", label: "Tümü", days: null },
] as const satisfies readonly { value: WeightRange; label: string; days: number | null }[];

/** Aralığın ilk günü (bugün dahil son N gün); "Tümü" için null. */
export function weightRangeStart(range: WeightRange, todayKey: TaskDateKey): TaskDateKey | null {
  const days = WEIGHT_RANGES.find((option) => option.value === range)?.days ?? null;
  return days === null ? null : addDaysToDateKey(todayKey, -(days - 1));
}

/**
 * Seçilebilir aralıklar, kısadan uzuna. "Tümü" hep vardır; 1 ay ve 3 ay yalnız geçmiş o aralıktan uzunsa (yoksa "Tümü"
 * ile aynı grafiği gösterirdi) ve aralıkta en az bir kayıt varsa (boş grafik seçtirilmez). Tek seçenek kalırsa ekran
 * seçimi göstermez.
 */
export function availableWeightRanges(logs: readonly WeightLog[], todayKey: TaskDateKey): WeightRange[] {
  const first = logs[0]?.day;
  return WEIGHT_RANGES.filter(({ value }) => {
    const start = weightRangeStart(value, todayKey);
    if (start === null) return true;
    return first !== undefined && first < start && logs.some((log) => log.day >= start);
  }).map((option) => option.value);
}

/** Hiç kayıt yokken çizilen boş eksenin uzunluğu (gün): bugüne uzanan bir hafta. */
export const WEIGHT_HISTORY_EMPTY_SPAN_DAYS = 6;

export type WeightHistory = {
  /** Gösterilen aralık (istenen aralık seçilemiyorsa "Tümü"). */
  range: WeightRange;
  available: WeightRange[];
  /**
   * Zaman ekseninin ilk ve son günü: aralıktaki ilk ve son kayıt. Grafik veriyle başlar, veriyle biter; kayıtsız günlerle
   * dolu boş bir kenar kalmaz. Kayıt yoksa bugüne uzanan bir hafta.
   */
  start: TaskDateKey;
  end: TaskDateKey;
  /** Aralıktaki kayıtlar, eskiden yeniye. */
  logs: WeightLog[];
  first: WeightLog | null;
  last: WeightLog | null;
  /** Son kayıt − aralıktaki ilk kayıt (en az iki kayıtta). */
  changeKg: number | null;
  tone: DiffTone;
};

/**
 * Kilo geçmişi: aralıktaki kayıtlar ve aralığın ilk kaydından son kayda değişim (rengi hedefe göre, `weightDiffTone`).
 * Eksen aralıktaki ilk kayıttan son kayda uzanır (aralık "1 ay" olsa da ilk kayıt 1 Aralık'taysa eksen 1 Aralık'ta başlar).
 */
export function buildWeightHistory(
  all: readonly WeightLog[],
  { range, todayKey, goal }: { range: WeightRange; todayKey: TaskDateKey; goal: NutritionGoal | string | null | undefined },
): WeightHistory {
  const available = availableWeightRanges(all, todayKey);
  const shown = available.includes(range) ? range : "all";
  const rangeStart = weightRangeStart(shown, todayKey);
  const logs = rangeStart ? all.filter((log) => log.day >= rangeStart) : [...all];
  const first = logs[0] ?? null;
  const last = logs[logs.length - 1] ?? null;
  const changeKg = first && last && logs.length >= 2 ? roundTo(last.kg - first.kg, 1) : null;
  return {
    range: shown,
    available,
    start: first?.day ?? addDaysToDateKey(todayKey, -WEIGHT_HISTORY_EMPTY_SPAN_DAYS),
    end: last?.day ?? todayKey,
    logs,
    first,
    last,
    changeKg,
    tone: changeKg === null ? "neutral" : weightDiffTone(changeKg, goal),
  };
}

// ---------- Metinler -----------------------------------------------------------------------------------

const WEEKDAY_LONG = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];
const MONTH_LONG = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
// Ay adına gelen ayrılma ("12 Kasım'dan", "3 Mart'tan") ve yönelme ("12 Kasım'a", "1 Eylül'e") ekleri; ünlü uyumu ve
// ünsüz benzeşmesi her ay için sabittir.
const MONTH_ABLATIVE = ["tan", "tan", "tan", "dan", "tan", "dan", "dan", "tan", "den", "den", "dan", "tan"];
const MONTH_DATIVE = ["a", "a", "a", "a", "a", "a", "a", "a", "e", "e", "a", "a"];
// Sayıya gelen ek son okunan sözcüğe göre: birler (bir, iki, üç…), birler sıfırsa onlar (on, yirmi…), o da sıfırsa
// yüz/bin ("2000'den", "2000'e").
const UNIT_ABLATIVE = ["", "den", "den", "ten", "ten", "ten", "dan", "den", "den", "dan"];
const TENS_ABLATIVE = ["", "dan", "den", "dan", "tan", "den", "tan", "ten", "den", "dan"];
const UNIT_DATIVE = ["", "e", "ye", "e", "e", "e", "ya", "ye", "e", "a"];
const TENS_DATIVE = ["", "a", "ye", "a", "a", "ye", "a", "e", "e", "a"];

function dateParts(dateKey: string) {
  const [year, month, day] = dateKey.split("-").map(Number);
  return { year, month: month - 1, day, weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay() };
}

function yearWithSuffix(year: number, units: readonly string[], tensTable: readonly string[], hundreds: string) {
  const unit = year % 10;
  if (unit) return `${year}'${units[unit]}`;
  const tens = Math.floor(year / 10) % 10;
  if (tens) return `${year}'${tensTable[tens]}`;
  return `${year}'${hundreds}`;
}

/** Yıla gelen ayrılma eki: "2025'ten", "2026'dan", "2030'dan", "2000'den". */
export function yearAblative(year: number) {
  return yearWithSuffix(year, UNIT_ABLATIVE, TENS_ABLATIVE, "den");
}

/** Yıla gelen yönelme eki: "2025'e", "2026'ya", "2030'a", "2000'e". */
export function yearDative(year: number) {
  return yearWithSuffix(year, UNIT_DATIVE, TENS_DATIVE, "e");
}

/**
 * Kaydın günü: "Bugün" / "Dün" ve tam tarih ("Bugün · 7 Aralık Pazar"), başka gün yalnız tam tarih ("28 Kasım Cuma";
 * başka yılda "28 Kasım 2025 Cuma"). `title` liste satırının kısa yazımıdır ("Bugün", "Dün", "28 Kasım Cuma").
 */
export function weightLogDayLabel(dateKey: string, todayKey: string) {
  const { year, month, day, weekday } = dateParts(dateKey);
  const yearPart = year === dateParts(todayKey).year ? "" : ` ${year}`;
  const long = `${day} ${MONTH_LONG[month]}${yearPart} ${WEEKDAY_LONG[weekday]}`;
  const back = daysBeforeToday(dateKey, todayKey);
  const relative = back === 0 ? "Bugün" : back === 1 ? "Dün" : null;
  return { title: relative ?? long, full: relative ? withRelativeDay(relative, long) : long };
}

/** Değişimin başlangıcı (son kayıt için): "12 Kasım'dan beri"; başka yıldaysa "12 Kasım 2025'ten beri". */
export function weightSinceLabel(dateKey: string, todayKey: string) {
  const { year, month } = dateParts(dateKey);
  if (year !== dateParts(todayKey).year) return `${formatDateKey(dateKey)} ${yearAblative(year)} beri`;
  return `${formatDateKey(dateKey)}'${MONTH_ABLATIVE[month]} beri`;
}

/** Karşılaştırmanın tabanı (geçmiş bir kayıt için): "12 Kasım'a göre"; başka yıldaysa "12 Kasım 2025'e göre". */
export function weightComparedToLabel(dateKey: string, todayKey: string) {
  const { year, month } = dateParts(dateKey);
  if (year !== dateParts(todayKey).year) return `${formatDateKey(dateKey)} ${yearDative(year)} göre`;
  return `${formatDateKey(dateKey)}'${MONTH_DATIVE[month]} göre`;
}

/** Değişim: "−2,6 kg"; sıfırsa "Değişmedi". */
export function formatWeightChange(diff: number) {
  return Math.abs(diff) < 0.05 ? "Değişmedi" : `${formatSignedKg(diff)} kg`;
}

/** Aralığın ilk kaydı seçiliyken farkın yerine yazılan. */
const FIRST_LOG_CAPTION: Record<WeightRange, string> = {
  all: "İlk kayıt",
  month: "Son 1 ayın ilk kaydı",
  quarter: "Son 3 ayın ilk kaydı",
};

export type WeightReadout = {
  log: WeightLog;
  /** "Bugün · 7 Aralık Pazartesi", "28 Kasım Cumartesi". */
  dayLabel: string;
  /** Seçili kayıt − aralığın ilk kaydı; seçili kayıt aralığın ilk kaydıysa null. */
  changeKg: number | null;
  /** "−1,2 kg" ya da "Değişmedi"; fark yoksa null. */
  changeText: string | null;
  tone: DiffTone;
  /**
   * Farkın altındaki satır: son kayıt seçiliyken "12 Kasım'dan beri", geçmiş bir kayıt seçiliyken "12 Kasım'a göre";
   * aralığın ilk kaydı seçiliyken farkın yerine "İlk kayıt" ("Son 1 ayın ilk kaydı").
   */
  caption: string;
};

/**
 * Grafiğin üstündeki başlık, seçili kayda göre: kilosu, günü ve aralığın ilk kaydına göre farkı (rengi hedefe göre,
 * `weightDiffTone`). Fark ile seçili kayıt hep aynı kayıttır: geçmiş bir noktaya dokununca fark da o noktanınkidir.
 */
export function weightReadout(
  history: WeightHistory,
  index: number,
  { todayKey, goal }: { todayKey: string; goal: NutritionGoal | string | null | undefined },
): WeightReadout | null {
  const log = history.logs[index];
  const first = history.first;
  if (!log || !first) return null;
  const dayLabel = weightLogDayLabel(log.day, todayKey).full;
  if (index === 0) return { log, dayLabel, changeKg: null, changeText: null, tone: "neutral", caption: FIRST_LOG_CAPTION[history.range] };
  const changeKg = roundTo(log.kg - first.kg, 1);
  const isLast = index === history.logs.length - 1;
  return {
    log,
    dayLabel,
    changeKg,
    changeText: formatWeightChange(changeKg),
    tone: weightDiffTone(changeKg, goal),
    caption: isLast ? weightSinceLabel(first.day, todayKey) : weightComparedToLabel(first.day, todayKey),
  };
}

// ---------- Grafik ---------------------------------------------------------------------------------------

const DAY_MS = 86_400_000;

function dayNumber(dateKey: string) {
  const { year, month, day } = dateParts(dateKey);
  return Math.round(Date.UTC(year, month, day) / DAY_MS);
}

/** İki kayıt arasında bundan uzun boşluk varsa çizgi kesiklidir (aradaki günler ölçülmedi). */
export const WEIGHT_GAP_DAYS = 14;

const WEIGHT_STEPS = [0.2, 0.5, 1, 2, 5, 10, 20, 50];

/**
 * Kilo ekseni: verinin ortasında, en az 1 kg aralık (küçük oynama dik bir uçurum gibi görünmesin), üstte ve altta
 * aralığın dörtte biri kadar pay. Çizgiler yuvarlak adımlarda (0,2 / 0,5 / 1 / 2 / 5 kg), en çok `maxTicks` tane.
 */
export function weightScale(values: readonly number[], { minSpan = 1, maxTicks = 4 } = {}) {
  const low = Math.min(...values);
  const high = Math.max(...values);
  const span = Math.max(high - low, minSpan);
  const middle = (low + high) / 2;
  const lo = middle - span * 0.75;
  const hi = middle + span * 0.75;
  const count = (step: number) => Math.floor(hi / step + 1e-9) - Math.ceil(lo / step - 1e-9) + 1;
  const step = WEIGHT_STEPS.find((candidate) => count(candidate) <= maxTicks) ?? WEIGHT_STEPS[WEIGHT_STEPS.length - 1];
  const ticks: number[] = [];
  for (let index = Math.ceil(lo / step - 1e-9); index * step <= hi + 1e-9; index += 1) ticks.push(roundTo(index * step, 1));
  return { lo, hi, step, ticks };
}

const tickFormatter = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1 });

export type WeightXTick = { day: TaskDateKey; label: string };

/**
 * Zaman ekseninin etiketleri, en çok `maxTicks`. İki aya kadar gün etiketleri ("30 Kas", bugünse "Bugün") son günden geriye
 * eşit adımla (1, 2, 3 gün ya da 1, 2, 4, 8 hafta), ilki eksenin ilk günü; daha uzun eksende ay başları ("Kas"; Ocak'ta yıl
 * da), en yeni aydan geriye eşit aralıkla.
 */
export function weightXTicks(start: TaskDateKey, end: TaskDateKey, todayKey: string, maxTicks = 4): WeightXTick[] {
  const span = dayNumber(end) - dayNumber(start);
  if (span <= 62) {
    const step = [1, 2, 3, 7, 14, 28, 56].find((candidate) => Math.floor(span / candidate) + 1 <= maxTicks) ?? 56;
    const label = (day: TaskDateKey) => ({ day, label: day === todayKey ? "Bugün" : formatShortDate(day) });
    const ticks: WeightXTick[] = [];
    for (let offset = 0; offset <= span; offset += step) ticks.unshift(label(addDaysToDateKey(end, -offset)));
    // İlk etiket eksenin ilk gününe (ilk kayda) oturur: geriye sayım ona denk gelmediyse en eski etiketin yerini alır.
    // Komşu etiketle arası bir adımdan az olmaz, sığar.
    if (ticks.length > 1 && ticks[0].day !== start) ticks[0] = label(start);
    return ticks;
  }
  const months: TaskDateKey[] = [];
  const { year, month } = dateParts(end);
  for (let back = 0; ; back += 1) {
    const date = new Date(Date.UTC(year, month - back, 1));
    const key = date.toISOString().slice(0, 10) as TaskDateKey;
    if (key < start) break;
    months.unshift(key);
  }
  const every = [1, 2, 3, 4, 6, 12].find((candidate) => Math.ceil(months.length / candidate) <= maxTicks) ?? 12;
  return months
    .filter((_, index) => (months.length - 1 - index) % every === 0)
    .map((day) => ({ day, label: dateParts(day).month === 0 ? `${formatShortMonth(day)} ${dateParts(day).year}` : formatShortMonth(day) }));
}

export type WeightChartPoint = WeightLog & { x: number; y: number };

export type WeightChart = {
  points: WeightChartPoint[];
  /** Ardışık iki kayıt arası çizgiler; arada `WEIGHT_GAP_DAYS`'ten uzun boşluk varsa kesikli. */
  segments: { from: WeightChartPoint; to: WeightChartPoint; gap: boolean }[];
  yTicks: { kg: number; y: number; label: string }[];
  xTicks: (WeightXTick & { x: number })[];
  /** Noktalar ayrı ayrı çizilecek kadar seyrek mi (değilse yalnız seçili nokta çizilir). */
  showDots: boolean;
};

/** En çok bu kadar kayıtta noktalar ayrı ayrı çizilir. */
export const WEIGHT_DOTS_MAX = 40;
/**
 * Noktalar, ardışık iki kayıt arası en az bu kadarsa (0–100 genişliğin yüzdesi; 393 px'te ≈ 7 px) çizilir: bir ayda her
 * gün tartılan da noktalı görünür, aylar boyunca her gün tartılanın çizgisi boncuk dizisine dönmez.
 */
export const WEIGHT_DOTS_MIN_GAP = 2.2;

/**
 * Grafik geometrisi (0–100 koordinat; x soldan sağa, y yukarıdan aşağı). x gerçek tarihe göredir: aradaki kayıtsız günler
 * sıkışmaz; ilk kayıt solda, son kayıt sağda, tek kayıt (ya da tek güne düşen eksen) ortadadır. Noktalar kenara yapışmasın
 * diye yatayda `inset` kadar pay bırakılır.
 */
export function weightHistoryChart(history: WeightHistory, todayKey: string, { inset = 5 }: { inset?: number } = {}): WeightChart {
  const startNumber = dayNumber(history.start);
  const span = dayNumber(history.end) - startNumber;
  const xOf = (day: string) =>
    span <= 0 ? 50 : roundTo(inset + ((dayNumber(day) - startNumber) / span) * (100 - 2 * inset), 2);
  const xTicks = weightXTicks(history.start, history.end, todayKey).map((tick) => ({ ...tick, x: xOf(tick.day) }));
  if (history.logs.length === 0) return { points: [], segments: [], yTicks: [], xTicks, showDots: false };

  const scale = weightScale(history.logs.map((log) => log.kg));
  const yOf = (kg: number) => roundTo(((scale.hi - kg) / (scale.hi - scale.lo)) * 100, 2);
  const points = history.logs.map((log) => ({ ...log, x: xOf(log.day), y: yOf(log.kg) }));
  const segments = points.slice(1).map((to, index) => {
    const from = points[index];
    return { from, to, gap: dayNumber(to.day) - dayNumber(from.day) > WEIGHT_GAP_DAYS };
  });
  const yTicks = scale.ticks
    .map((kg) => ({ kg, y: yOf(kg), label: tickFormatter.format(kg) }))
    .filter((tick) => tick.y >= 6 && tick.y <= 94);
  const minGap = segments.reduce((gap, segment) => Math.min(gap, segment.to.x - segment.from.x), Number.POSITIVE_INFINITY);
  return { points, segments, yTicks, xTicks, showDots: points.length <= WEIGHT_DOTS_MAX && minGap >= WEIGHT_DOTS_MIN_GAP };
}

/** x konumuna (0–100) en yakın kaydın sırası; kayıt yoksa -1. */
export function nearestWeightPoint(points: readonly { x: number }[], x: number) {
  let best = -1;
  let distance = Number.POSITIVE_INFINITY;
  points.forEach((point, index) => {
    const current = Math.abs(point.x - x);
    // Eşit uzaklıkta yeni kayıt kazanır (aynı güne denk gelen yoğun grafikte son kayıt).
    if (current <= distance) {
      best = index;
      distance = current;
    }
  });
  return best;
}

// ---------- Liste ----------------------------------------------------------------------------------------

export type WeightListEntry = WeightLog & {
  /** Önceki kayda göre fark (aralık dışındaki önceki kayıt dahil); ilk kayıtta null. */
  diffKg: number | null;
  label: string;
};

/** Ay başlıklı gruplar: başlık ayın adı; tek grup (kısa liste) başlıksızdır (`label` null). */
export type WeightMonthGroup = { key: string; label: string | null; entries: WeightListEntry[] };

/** Liste bu kadar kayıttan uzunsa (ve birden çok aya yayılıyorsa) ay ay başlıklanır; kısa liste tek parçadır. */
export const WEIGHT_LIST_GROUP_ABOVE = 10;

/**
 * Kayıt listesi: aralıktaki kayıtlar yeniden eskiye; uzun listede ay ay gruplanmış ("Aralık"; başka yılda "Kasım 2025").
 * Her kaydın farkı bir önceki kayda göredir (aralığın ilk kaydı da aralık dışındaki önceki kayda göre).
 */
export function weightMonthGroups(all: readonly WeightLog[], history: WeightHistory, todayKey: string): WeightMonthGroup[] {
  const shown = new Set(history.logs.map((log) => log.day));
  const groups: WeightMonthGroup[] = [];
  for (let index = all.length - 1; index >= 0; index -= 1) {
    const log = all[index];
    if (!shown.has(log.day)) continue;
    const previous = index > 0 ? all[index - 1] : null;
    const key = log.day.slice(0, 7);
    const { year, month } = dateParts(log.day);
    let group = groups[groups.length - 1];
    if (!group || group.key !== key) {
      group = { key, label: year === dateParts(todayKey).year ? MONTH_LONG[month] : `${MONTH_LONG[month]} ${year}`, entries: [] };
      groups.push(group);
    }
    group.entries.push({
      ...log,
      diffKg: previous ? roundTo(log.kg - previous.kg, 1) : null,
      label: weightLogDayLabel(log.day, todayKey).title,
    });
  }
  if (groups.length === 0 || (history.logs.length > WEIGHT_LIST_GROUP_ABOVE && groups.length > 1)) return groups;
  return [{ key: "all", label: null, entries: groups.flatMap((group) => group.entries) }];
}
