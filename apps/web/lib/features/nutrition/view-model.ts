import type {
  MealEntryInput,
  MealEntryRow,
  MealEntrySource,
  NutritionGoal,
  NutritionMeal,
  NutritionWeekDay,
  TaskDateKey,
} from "@lumimate/shared";
import { withRelativeDay } from "../date/relative-day.ts";
import { roundTo } from "./calculations.ts";
import { formatDateKey, formatNumber } from "./labels.ts";

// Beslenme ekranının (redesign) saf görünüm hesapları: öğün sırası ve varsayılan öğün, gün seçimi, kilo eğilimi,
// haftalık kalori çubukları, hedef adımları. Tarayıcıya ve veritabanına dokunmaz;
// birim testleri tests/unit/nutrition-view.test.mjs içindedir.

const TIME_ZONE = "Europe/Istanbul";

/**
 * Ekrandaki öğün sırası: Kahvaltı, Öğle, Akşam, Ara öğün. Sabit tür sırasıdır; kayıt saati sırayı değiştirmez (16:00'daki
 * ara öğün de akşamın altında kalır). Öğün satırları, öğün detayı ve öğün seçimleri bunu kullanır; get_nutrition_day ve
 * AI araçları (NUTRITION_MEALS) aynı sıradadır.
 */
export const MEAL_DISPLAY_ORDER: readonly NutritionMeal[] = ["breakfast", "lunch", "dinner", "snack"];

function entryTime(entry: { created_at?: string | null }) {
  const time = entry.created_at ? new Date(entry.created_at).getTime() : Number.NaN;
  return Number.isNaN(time) ? Number.POSITIVE_INFINITY : time;
}

/**
 * Bir öğünün kalemleri ekrandaki sırayla: kayıt saatine göre, en eski önce (get_nutrition_day'in sırası). Saati okunamayan
 * kalem sona gider; saati eşit kalemler geldikleri sırada kalır. Girdi değişmez.
 */
export function mealEntriesInOrder<T extends { meal: string; created_at?: string | null }>(entries: readonly T[], meal: NutritionMeal): T[] {
  return entries
    .filter((entry) => entry.meal === meal)
    .sort((a, b) => {
      const left = entryTime(a);
      const right = entryTime(b);
      return left === right ? 0 : left < right ? -1 : 1;
    });
}

/** "Öğle yemeğine ekle" gibi onay etiketleri ve toast metinleri için yönelme halleri. */
export const MEAL_TARGET_COPY: Record<NutritionMeal, { add: string; dative: string }> = {
  breakfast: { add: "Kahvaltıya ekle", dative: "kahvaltıya" },
  snack: { add: "Ara öğüne ekle", dative: "ara öğüne" },
  lunch: { add: "Öğle yemeğine ekle", dative: "öğle yemeğine" },
  dinner: { add: "Akşam yemeğine ekle", dative: "akşam yemeğine" },
};

function istanbulHour(date: Date) {
  const hour = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: TIME_ZONE }).format(date);
  return Number(hour) % 24;
}

/**
 * Öğün belirtilmediğinde kullanılan öğün; AI öğün ayrıştırıcısının saat kuralıyla aynıdır (meal-parser.ts):
 * 05:00–10:59 kahvaltı, 11:00–15:59 öğle, 16:00–17:59 ara öğün, 18:00–22:59 akşam, diğer saatler ara öğün.
 */
export function defaultMealForTime(date: Date = new Date()): NutritionMeal {
  const hour = istanbulHour(date);
  if (hour >= 5 && hour < 11) return "breakfast";
  if (hour >= 11 && hour < 16) return "lunch";
  if (hour >= 16 && hour < 18) return "snack";
  if (hour >= 18 && hour < 23) return "dinner";
  return "snack";
}

/**
 * Bir öğüne eklenen kalemlerin başarı metni: "Muz öğle yemeğine eklendi", "3 kalem eklendi". Geçmiş güne eklenince
 * gün söylenir (`nutritionDayPhrase`): "Yumurta dün kahvaltıya eklendi".
 */
export function addedMessage(names: readonly string[], meals: readonly NutritionMeal[], dayPhrase?: string | null) {
  const subject = names.length === 1 ? names[0] : `${names.length} kalem`;
  const when = dayPhrase ? ` ${dayPhrase}` : "";
  const unique = new Set(meals);
  return unique.size === 1 ? `${subject}${when} ${MEAL_TARGET_COPY[meals[0]].dative} eklendi` : `${subject}${when} eklendi`;
}

// ---------- Gün seçimi (geçmiş güne kayıt) --------------------------------------------------------------
// Anahtarlar "YYYY-MM-DD" İstanbul takvim günüdür; hesap UTC gece yarısı üzerinden yapılır (saat dilimi kayması yok).

/** Beslenme'de bugünden en çok kaç gün geriye gidilir. */
export const NUTRITION_PAST_DAYS = 30;

const DAY_MS = 86_400_000;
const WEEKDAY_LONG = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];
// Ay adına gelen bulunma eki ("28 Ekim'de", "3 Mart'ta"); ünlü uyumu ve ünsüz benzeşmesi her ay için sabittir.
const MONTH_LOCATIVE = ["ta", "ta", "ta", "da", "ta", "da", "da", "ta", "de", "de", "da", "ta"];
const NBSP = " ";

function dateKeyToUtc(dateKey: string) {
  const [year, month, day] = dateKey.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
}

function shiftDateKey(dateKey: string, amount: number) {
  return new Date(dateKeyToUtc(dateKey) + amount * DAY_MS).toISOString().slice(0, 10) as TaskDateKey;
}

/** Günün bugünden kaç gün önce olduğu: bugün 0, dün 1 (ileri tarih negatif). */
export function daysBeforeToday(dateKey: string, todayKey: string) {
  return Math.round((dateKeyToUtc(todayKey) - dateKeyToUtc(dateKey)) / DAY_MS);
}

/** Seçilebilir gün bugün ya da en çok 30 gün öncesidir; dışındaki gün en yakın sınıra oturur. */
export function clampNutritionDay(dateKey: string, todayKey: string): TaskDateKey {
  const back = daysBeforeToday(dateKey, todayKey);
  if (back <= 0) return todayKey as TaskDateKey;
  if (back > NUTRITION_PAST_DAYS) return shiftDateKey(todayKey, -NUTRITION_PAST_DAYS);
  return dateKey as TaskDateKey;
}

/** Önceki (−1) ya da sonraki (+1) gün, sınırlara oturtulmuş. */
export function shiftNutritionDay(dateKey: string, amount: number, todayKey: string) {
  return clampNutritionDay(shiftDateKey(dateKey, amount), todayKey);
}

/** Gün gezinmesi: bugün mü; geri (30 gün sınırına kadar) ve ileri (bugüne kadar) gidilebilir mi. */
export function nutritionDayNav(dateKey: string, todayKey: string) {
  const back = daysBeforeToday(dateKey, todayKey);
  return { isToday: back <= 0, canGoBack: back < NUTRITION_PAST_DAYS, canGoForward: back > 0 };
}

/** "28 Ekim Salı"; gün ve ay bölünmez boşlukla (dar ekranda satır yalnız haftanın gününden önce kırılır). */
function longDayLabel(dateKey: string) {
  const weekday = WEEKDAY_LONG[new Date(dateKeyToUtc(dateKey)).getUTCDay()];
  return `${formatDateKey(dateKey).replace(" ", NBSP)} ${weekday}`;
}

/** Başlıktaki gün: "Bugün" / "Dün" (altında tarih) ya da "28 Ekim Salı" (altında "2 gün önce"). */
export function nutritionDayLabel(dateKey: string, todayKey: string) {
  const back = daysBeforeToday(dateKey, todayKey);
  if (back === 0) return { title: "Bugün", detail: longDayLabel(dateKey) };
  if (back === 1) return { title: "Dün", detail: longDayLabel(dateKey) };
  return { title: longDayLabel(dateKey), detail: back > 1 ? `${back} gün önce` : "" };
}

/**
 * Kilo panelinin gün satırı (`dayTitle` nutritionDayLabel başlığı, `dateKey` ölçümün günü): "Bugün · 30 Ekim Cuma",
 * "Dün · 29 Ekim Perşembe"; başka gün başlığın kendisi ("28 Ekim Salı"). Plan ve Gün Akışı'yla aynı yazım.
 */
export function weightDayLine(dayTitle: string, dateKey: string) {
  return dayTitle === "Bugün" || dayTitle === "Dün" ? withRelativeDay(dayTitle, longDayLabel(dateKey)) : dayTitle;
}

/** Başarı metnindeki gün: bugün null, dün "dün", daha eski "28 Ekim'de". */
export function nutritionDayPhrase(dateKey: string, todayKey: string) {
  const back = daysBeforeToday(dateKey, todayKey);
  if (back === 0) return null;
  if (back === 1) return "dün";
  return `${formatDateKey(dateKey)}'${MONTH_LOCATIVE[Number(dateKey.slice(5, 7)) - 1]}`;
}

/**
 * Kilo kaydının başarı metni: "Kilo kaydedildi: 78,4 kg"; geçmiş günde "Dünkü kilo …", "28 Ekim kilosu …". Kilo
 * geçmişinden düzeltmede `updated`: "28 Ekim kilosu güncellendi: 78,2 kg".
 */
export function weightSavedMessage(weightKg: number, dateKey: string, todayKey: string, { updated = false } = {}) {
  const back = daysBeforeToday(dateKey, todayKey);
  const subject = back === 0 ? (updated ? "Bugünkü kilo" : "Kilo") : back === 1 ? "Dünkü kilo" : `${formatDateKey(dateKey)} kilosu`;
  return `${subject} ${updated ? "güncellendi" : "kaydedildi"}: ${formatKg(weightKg)} kg`;
}

/** Silinen kilo kaydının metni: "Bugünkü kilo silindi", "Dünkü kilo silindi", "28 Ekim kilosu silindi". */
export function weightDeletedMessage(dateKey: string, todayKey: string) {
  const back = daysBeforeToday(dateKey, todayKey);
  const subject = back === 0 ? "Bugünkü kilo" : back === 1 ? "Dünkü kilo" : `${formatDateKey(dateKey)} kilosu`;
  return `${subject} silindi`;
}

const timeFormatter = new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: TIME_ZONE });
const dateKeyFormatter = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: TIME_ZONE });

/** Anın İstanbul takvim günü ("YYYY-MM-DD"). */
function istanbulDateKey(time: number) {
  const parts = Object.fromEntries(dateKeyFormatter.formatToParts(new Date(time)).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/**
 * Öğünün saati: öğünün kendi gününde girilen ilk kaydının saati (sıralamadan bağımsız, en erken created_at). Yeme saati
 * ayrıca tutulmaz; geçmiş güne sonradan girilen kayıt (created_at günü öğünün günü değil) saat sayılmaz. Uygun kayıt
 * yoksa null (saat gösterilmez).
 */
export function mealStartTime(entries: readonly { created_at?: string | null }[], dayKey: string) {
  let earliest: number | null = null;
  for (const entry of entries) {
    const time = entry.created_at ? new Date(entry.created_at).getTime() : Number.NaN;
    if (Number.isNaN(time) || istanbulDateKey(time) !== dayKey) continue;
    if (earliest === null || time < earliest) earliest = time;
  }
  return earliest === null ? null : timeFormatter.format(new Date(earliest));
}

const kgFormatter = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const litreFormatter = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 });
const integerFormatter = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 });

/** Kilo her zaman tek ondalıkla: 78,4. */
export function formatKg(value: number) {
  return kgFormatter.format(value);
}

/** İşaretli kilo farkı (tipografik eksi): "−0,6", "+0,4", "0,0". */
export function formatSignedKg(diff: number) {
  const rounded = roundTo(diff, 1);
  if (rounded === 0) return kgFormatter.format(0);
  return `${rounded < 0 ? "−" : "+"}${kgFormatter.format(Math.abs(rounded))}`;
}

/** ml → litre metni: 1500 → "1,5 L", 2000 → "2 L". */
export function formatLitres(ml: number) {
  return `${litreFormatter.format(ml / 1000)} L`;
}

export function formatInteger(value: number) {
  return integerFormatter.format(Math.round(value));
}

const macroFormatter = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1 });

/** Makro gramı: 6.8 → "6,8 g", 24 → "24 g". */
export function formatMacroGrams(value: number) {
  return `${macroFormatter.format(value)} g`;
}

/** "P 23,2 g · K 64,2 g · Y 12 g": her makro bölünmez boşlukla yazılır, satır yalnız " · " ayraçlarında kırılır. */
export function formatMacroLine(protein: number, carbs: number, fat: number) {
  return [
    ["P", protein],
    ["K", carbs],
    ["Y", fat],
  ]
    .map(([label, value]) => `${label} ${macroFormatter.format(Number(value))} g`)
    .join(" · ");
}

/** Kalemin miktar satırı: "1 kase · 250 g", "100 g" (birim gram ve miktar gramla aynıysa gram tekrar edilmez). */
export function describeAmount(entry: { quantity: number | null; unit: string | null; grams: number | null }) {
  const amount =
    entry.quantity !== null ? [formatNumber(Number(entry.quantity)), entry.unit].filter(Boolean).join(" ") : entry.unit;
  const sameAsQuantity = entry.unit === "g" && entry.quantity !== null && Number(entry.quantity) === Number(entry.grams);
  const grams = entry.grams !== null && !sameAsQuantity ? `${formatNumber(Number(entry.grams))} g` : null;
  return [amount, grams].filter(Boolean).join(" · ");
}

// ---------- Geri alınabilir silme -----------------------------------------------------------------------

type MacroTotalsLike = { entry_count: number; kcal: number; protein_g: number; carbs_g: number; fat_g: number };
type HideableEntry = { id: string; meal: string; kcal: number; protein_g: number; carbs_g: number; fat_g: number };
type HideableDay = { date: string; entries: HideableEntry[]; meals: (MacroTotalsLike & { meal: string })[]; totals: MacroTotalsLike };
type HideableWeekDay = { day: string; kcal: number; entry_count: number };

function subtractEntries<T extends MacroTotalsLike>(total: T, removed: readonly HideableEntry[]): T {
  if (removed.length === 0) return total;
  const sum = (key: "kcal" | "protein_g" | "carbs_g" | "fat_g") => removed.reduce((acc, entry) => acc + Number(entry[key]), 0);
  return {
    ...total,
    entry_count: Math.max(0, total.entry_count - removed.length),
    kcal: Math.max(0, Math.round(Number(total.kcal) - sum("kcal"))),
    protein_g: Math.max(0, roundTo(Number(total.protein_g) - sum("protein_g"), 1)),
    carbs_g: Math.max(0, roundTo(Number(total.carbs_g) - sum("carbs_g"), 1)),
    fat_g: Math.max(0, roundTo(Number(total.fat_g) - sum("fat_g"), 1)),
  };
}

/**
 * Silinmesi "Geri al" süresince ertelenen kalemler ekrandan çıkarılmış gün ve 7 gün özeti: kalemler, öğün özetleri,
 * günün toplamı ve haftadaki bugünün çubuğu yeniden hesaplanır. Gizlenecek kalem yoksa aynı nesneler döner.
 */
export function hideEntries<D extends HideableDay, W extends HideableWeekDay>(
  day: D,
  week: W[] | null,
  hiddenIds: ReadonlySet<string>,
): { day: D; week: W[] | null } {
  const removed = hiddenIds.size ? day.entries.filter((entry) => hiddenIds.has(entry.id)) : [];
  if (removed.length === 0) return { day, week };
  const removedKcal = removed.reduce((acc, entry) => acc + Number(entry.kcal), 0);
  return {
    day: {
      ...day,
      entries: day.entries.filter((entry) => !hiddenIds.has(entry.id)),
      meals: day.meals.map((meal) => subtractEntries(meal, removed.filter((entry) => entry.meal === meal.meal))),
      totals: subtractEntries(day.totals, removed),
    },
    week: week
      ? week.map((weekDay) =>
          weekDay.day === day.date
            ? {
                ...weekDay,
                kcal: Math.max(0, Math.round(Number(weekDay.kcal) - removedKcal)),
                entry_count: Math.max(0, weekDay.entry_count - removed.length),
              }
            : weekDay,
        )
      : null,
  };
}

// ---------- Su: iyimser ekleme ve geri alma kuyruğu -----------------------------------------------------
// Her dokunuş bir işlemdir ve sırayla yazılır (biri bitmeden diğeri gönderilmez); ekran sunucu verisine bekleyen
// işlemleri ekleyerek anında güncellenir. Biten işlem, yazmadan sonra başlayan bir okuma gelene kadar sayılır.

export type WaterOp = {
  key: number;
  /** İşlemin günü (dokunulduğu anda gösterilen gün). */
  day: string;
  kind: "add" | "remove";
  amountMl: number;
  /** add: yazılan kaydın kimliği (cevap gelince); remove: silinecek kayıt. */
  logId: string | null;
  status: "queued" | "sending" | "done";
  /** Yazmanın bittiği an (performance.now()); bundan sonra başlayan okuma işlemi yansıtır. */
  completedAt: number | null;
  /** Gönderilirken "−" ile geri alınan ekleme: sayılmaz, cevap gelince kaydı silinir. */
  cancelled: boolean;
};

type WaterLogLike = { id: string; amount_ml: number };

/** Gösterilen günün sunucu verisi ve okumanın başladığı an (performance.now()). */
export type WaterServerState = { day: string; waterMl: number; logs: readonly WaterLogLike[]; fetchedAt: number };

/**
 * Artık ekranı etkilemeyen işlemler çıkar: bitmiş ve okumaya yansımış (okuma yazmadan sonra başladı) ya da başka güne
 * ait bitmiş işlemler (o gün yeniden okunurken yazmadan sonra okunur). Değişiklik yoksa aynı dizi döner.
 */
export function pruneWaterOps(ops: readonly WaterOp[], server: Pick<WaterServerState, "day" | "fetchedAt">): readonly WaterOp[] {
  const next = ops.filter(
    (op) => !(op.status === "done" && op.completedAt !== null && (op.day !== server.day || server.fetchedAt > op.completedAt)),
  );
  return next.length === ops.length ? ops : next;
}

function activeWater(server: WaterServerState, ops: readonly WaterOp[]) {
  const active = pruneWaterOps(
    ops.filter((op) => op.day === server.day),
    server,
  );
  const serverIds = new Set(server.logs.map((log) => log.id));
  const removed = new Set(active.flatMap((op) => (op.kind === "remove" && op.logId ? [op.logId] : [])));
  // Sayılan eklemeler: geri alınmamış, silinmeyecek ve sunucu verisinde henüz olmayanlar (kimliği okumada görünen
  // ekleme sunucu toplamında zaten var).
  const adds = active.filter(
    (op) => op.kind === "add" && !op.cancelled && !(op.logId && (removed.has(op.logId) || serverIds.has(op.logId))),
  );
  const remainingLogs = server.logs.filter((log) => !removed.has(log.id));
  const removedMl = server.logs.reduce((sum, log) => sum + (removed.has(log.id) ? Number(log.amount_ml) : 0), 0);
  return { adds, remainingLogs, removedMl };
}

/** "−" neyi geri alır: kuyruktaki eklemeyi düşürür, gönderilen eklemeyi iptal eder ya da son kaydı siler. */
export type WaterUndoTarget =
  | { type: "drop"; key: number }
  | { type: "cancel"; key: number }
  | { type: "remove"; logId: string; amountMl: number };

/**
 * En yeni görünen su kaydının geri alma yolu: önce bekleyen eklemeler (en yeniden), sonra sunucudaki son kayıt
 * (water_logs eski → yeni). Kimliği bilinmeyen bitmiş ekleme hedeflenemez, bir öncekine geçilir. Yoksa null.
 */
export function waterUndoTarget(server: WaterServerState, ops: readonly WaterOp[]): WaterUndoTarget | null {
  const { adds, remainingLogs } = activeWater(server, ops);
  for (let index = adds.length - 1; index >= 0; index -= 1) {
    const op = adds[index];
    if (op.status === "queued") return { type: "drop", key: op.key };
    if (op.status === "sending") return { type: "cancel", key: op.key };
    if (op.logId) return { type: "remove", logId: op.logId, amountMl: op.amountMl };
  }
  const last = remainingLogs.at(-1);
  return last ? { type: "remove", logId: last.id, amountMl: Number(last.amount_ml) } : null;
}

/** Ekrandaki su: sunucu toplamı − silinmekte olan kayıtlar + bekleyen eklemeler (yalnız gösterilen günün işlemleri). */
export function waterView(server: WaterServerState, ops: readonly WaterOp[]) {
  const { adds, removedMl } = activeWater(server, ops);
  const addedMl = adds.reduce((sum, op) => sum + op.amountMl, 0);
  return {
    waterMl: Math.max(0, Number(server.waterMl) - removedMl + addedMl),
    canUndo: waterUndoTarget(server, ops) !== null,
  };
}

// ---------- Kilo eğilimi --------------------------------------------------------------------------------

type WeekWeight = Pick<NutritionWeekDay, "day" | "weight_kg">;

export type WeightTrend = {
  /** Son 7 gün penceresindeki (bugün dahil) kilo kayıtları; index 0 = 6 gün önce, 6 = bugün. */
  points: { index: number; kg: number }[];
  /** Penceredeki son kayıt − ilk kayıt; en az iki kayıt yoksa null. */
  diffKg: number | null;
  /** Penceredeki ilk kayıt (kilo ekleme panelinde haftalık fark bunun üzerinden hesaplanır). */
  referenceKg: number | null;
};

export function buildWeightTrend(week: readonly WeekWeight[] | null): WeightTrend {
  const points = (week ?? [])
    .map((day, index) => ({ index, kg: day.weight_kg === null || day.weight_kg === undefined ? null : Number(day.weight_kg) }))
    .filter((point): point is { index: number; kg: number } => point.kg !== null && Number.isFinite(point.kg));
  const first = points[0] ?? null;
  const last = points.at(-1) ?? null;

  return {
    points,
    diffKg: first && last && points.length >= 2 ? roundTo(last.kg - first.kg, 1) : null,
    referenceKg: first ? first.kg : null,
  };
}

/**
 * Seçili günün kilo eğilimi: 7 gün penceresinin (bugüne göre) o güne kadarki kayıtları; bugün için `buildWeightTrend`
 * ile aynıdır. `referenceKg` kilo panelindeki haftalık farkın tabanıdır; penceredeki tek kayıt seçili günün kendisiyse
 * karşılaştırılacak önceki kayıt yoktur (null). Pencereden eski günde kayıt yoktur.
 */
export function weightTrendForDay(week: readonly WeekWeight[] | null, dateKey: string) {
  const days = week ?? [];
  const trend = buildWeightTrend(days.filter((day) => day.day <= dateKey));
  const dayIndex = days.findIndex((day) => day.day === dateKey);
  const onlySelf = trend.points.length === 1 && trend.points[0].index === dayIndex;
  return { trend, referenceKg: trend.points.length > 0 && !onlySelf ? trend.referenceKg : null };
}

/** Farkın rengi hedefe göre: kilo verme hedefinde düşüş iyi, kilo almada artış iyi, korumada nötr. */
export function weightDiffTone(diff: number, goal: NutritionGoal | string | null | undefined): "good" | "warn" | "neutral" {
  if (Math.abs(diff) < 0.05) return "neutral";
  if (goal === "lose") return diff < 0 ? "good" : "warn";
  if (goal === "gain") return diff > 0 ? "good" : "warn";
  return "neutral";
}

/** Kilo grafiği (viewBox 130×48): gün sırasına göre x, en az 0,6 kg aralıkla ölçeklenmiş y. */
export function weightChartPoints(points: readonly { index: number; kg: number }[], slots = 7) {
  if (points.length === 0) return [];
  const values = points.map((point) => point.kg);
  const hi = Math.max(...values);
  const lo = Math.min(...values);
  const range = Math.max(0.6, hi - lo);
  const top = hi + (range - (hi - lo)) / 2;
  return points.map((point) => ({
    x: roundTo((point.index * 130) / Math.max(1, slots - 1), 1),
    y: roundTo(8 + ((top - point.kg) / range) * 32, 1),
  }));
}

// ---------- Haftalık kalori -----------------------------------------------------------------------------

type WeekKcal = Pick<NutritionWeekDay, "day" | "kcal" | "entry_count">;

export type WeeklyBar = {
  day: string;
  kcal: number;
  logged: boolean;
  heightPct: number;
  over: boolean;
  isToday: boolean;
  /** Ekranda seçili gün (yalnız pencerede ise). */
  isSelected: boolean;
  /** Güçlü vurgu: seçili gün penceredeyse o, değilse bugün. */
  highlighted: boolean;
};

/**
 * 7 günlük kalori çubukları; ölçek hedefin ve en yüksek günün %8 üstü. Ortalama yalnız kayıt girilen günlerden;
 * loggedDays kayıt girilen gün, overDays hedefi aşan gün sayısıdır. Pencere bugüne göredir; vurgu ekranda seçili güne
 * (`selectedKey`, varsayılan bugün) gider, seçili gün pencere dışındaysa bugünde kalır.
 */
export function buildWeeklyBars(week: readonly WeekKcal[], kcalTarget: number, todayKey: string, selectedKey: string = todayKey) {
  const maxKcal = Math.max(0, ...week.map((day) => day.kcal));
  const scale = Math.max(kcalTarget, maxKcal, 1) * 1.08;
  const highlightKey = week.some((day) => day.day === selectedKey) ? selectedKey : todayKey;
  const bars: WeeklyBar[] = week.map((day) => ({
    day: day.day,
    kcal: day.kcal,
    logged: day.entry_count > 0,
    heightPct: day.entry_count > 0 ? Math.max(4, Math.min(100, (day.kcal / scale) * 100)) : 0,
    over: kcalTarget > 0 && day.kcal > kcalTarget,
    isToday: day.day === todayKey,
    isSelected: day.day === selectedKey,
    highlighted: day.day === highlightKey,
  }));
  const logged = week.filter((day) => day.entry_count > 0);
  const average = logged.length ? Math.round(logged.reduce((sum, day) => sum + day.kcal, 0) / logged.length) : null;

  return { bars, average, loggedDays: logged.length, overDays: bars.filter((bar) => bar.over).length };
}

// ---------- Kayıt ↔ RPC girdisi -------------------------------------------------------------------------

const ENTRY_SOURCES: readonly MealEntrySource[] = ["ai", "manual", "barcode", "library"];

type EntryValues = Pick<
  MealEntryRow,
  "meal" | "name" | "quantity" | "unit" | "grams" | "kcal" | "protein_g" | "carbs_g" | "fat_g" | "food_id" | "source"
>;

/** Silinen kaydı "Geri al" ile aynı değerlerle yeniden eklemek için add_meal_entries girdisi. */
export function entryToMealInput(entry: EntryValues): MealEntryInput {
  const source = (ENTRY_SOURCES as readonly string[]).includes(entry.source) ? (entry.source as MealEntrySource) : "manual";
  return {
    meal: entry.meal as NutritionMeal,
    name: entry.name,
    quantity: entry.quantity === null ? null : Number(entry.quantity),
    unit: entry.unit,
    grams: entry.grams === null ? null : Number(entry.grams),
    kcal: Number(entry.kcal),
    protein_g: Number(entry.protein_g),
    carbs_g: Number(entry.carbs_g),
    fat_g: Number(entry.fat_g),
    food_id: entry.food_id,
    source,
  };
}

export type LibraryFood = {
  id: string;
  name: string;
  serving_description: string | null;
  serving_grams: number | null;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
};

// ---------- Hedefler ------------------------------------------------------------------------------------

export type GoalKey = "kcal" | "protein" | "carbs" | "fat" | "water";
export type GoalValues = Record<GoalKey, number>;

/** Sınırlar nutrition_profiles check'leriyle aynı; adımlar prototipteki gibi (kalori 50, makro 5, su 250). */
export const GOAL_STEPS: Record<GoalKey, { min: number; max: number; step: number }> = {
  kcal: { min: 800, max: 6000, step: 50 },
  protein: { min: 0, max: 500, step: 5 },
  carbs: { min: 0, max: 1000, step: 5 },
  fat: { min: 0, max: 400, step: 5 },
  water: { min: 500, max: 6000, step: 250 },
};

/** Değeri bir adım ilerletir; adımın katı değilse önce en yakın kata oturur (2.676 → 2.700 ya da 2.650). */
export function stepGoalValue(key: GoalKey, value: number, direction: 1 | -1) {
  const { min, max, step } = GOAL_STEPS[key];
  const next = direction > 0 ? Math.floor(value / step) * step + step : Math.ceil(value / step) * step - step;
  return Math.min(max, Math.max(min, next));
}

export function sameMacroTargets(a: GoalValues, b: GoalValues) {
  return a.kcal === b.kcal && a.protein === b.protein && a.carbs === b.carbs && a.fat === b.fat;
}
