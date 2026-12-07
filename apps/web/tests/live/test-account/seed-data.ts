// Ajan test hesabının örnek verisi (saf modül: tanımlar, deterministik kimlikler, tarih hesabı). Yazan kod seed.ts,
// kaldıran kod reset.ts.
//
// Tekrar koşmaya dayanıklılık: kimlik alabilen kayıtlar (görev, su) uuid v5 ile hesap kimliğinden ve kayıt anahtarından
// türetilir; kimlik alamayanlar (öğün kalemi, tarif, kayıtlı öğün, tekrar kuralı, kilo, hava konumu, bellek) okunarak
// tanınır: sabit adlar/işaretler ya da tarihe bağlı deterministik değerler. "Seed kaydı mı?" sorusunun cevabı burada;
// reset yalnız bunlara dokunur.
//
// Tarihler İstanbul gününe göredir (uygulamayla aynı). Görevler bugünün −7…+7 günü; beslenme kayıtları geleceğe
// yazılamadığı için (sunucu sınırı) bugün ve öncesi.

import { createHash } from "node:crypto";

/** Bu modülün kimlik isim alanı (rastgele üretildi; değişirse eski seed kayıtları artık tanınmaz). */
export const SEED_NAMESPACE = "8f3c2a1e-6b7d-4c59-9e0f-2d4a6b8c1e37";

/** RFC 4122 sürüm 5 (SHA-1) uuid. */
export function uuidV5(name: string, namespace: string): string {
  const ns = Buffer.from(namespace.replace(/-/g, ""), "hex");
  if (ns.length !== 16) throw new Error("uuid v5 isim alanı geçersiz.");
  const bytes = createHash("sha1").update(ns).update(Buffer.from(name, "utf8")).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Hesaba özel deterministik kimlik (başka hesabın aynı anahtarıyla çakışmaz). */
export function seedId(userId: string, ...parts: Array<string | number>) {
  return uuidV5(`${userId}/${parts.join("/")}`, SEED_NAMESPACE);
}

// --- Tarih --------------------------------------------------------------------------------------------------------

export type DateKey = `${number}-${number}-${number}`;

export function istanbulDateKey(date = new Date()): DateKey {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}` as DateKey;
}

export function addDays(key: DateKey, days: number): DateKey {
  const date = new Date(`${key}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10) as DateKey;
}

/** 1970-01-01'den bu yana gün sayısı (tarihe bağlı deterministik değerler için). */
export function dayNumber(key: DateKey) {
  return Math.round(Date.parse(`${key}T00:00:00Z`) / 86_400_000);
}

// --- Görevler -----------------------------------------------------------------------------------------------------

export type SeedTask = {
  key: string;
  title: string;
  description: string | null;
  category: string;
  color: "purple" | "blue" | "green" | "orange" | "pink" | "slate";
  priority: "low" | "medium" | "high" | "urgent";
  /** Bugüne göre gün (−7…+7). */
  dayOffset: number;
  start: string | null;
  end: string | null;
  completed: boolean;
};

export const SEED_TASKS: readonly SeedTask[] = [
  { key: "sabah-yuruyusu", title: "Sabah yürüyüşü", description: "30 dakika, sahil yolu", category: "Sağlık", color: "green", priority: "medium", dayOffset: 0, start: "07:30", end: "08:00", completed: false },
  { key: "haftalik-rapor", title: "Haftalık raporu gönder", description: null, category: "İş", color: "purple", priority: "high", dayOffset: 0, start: "10:00", end: "11:00", completed: false },
  { key: "market", title: "Market alışverişi", description: "Süt, yumurta, sebze", category: "Ev", color: "orange", priority: "low", dayOffset: 0, start: null, end: null, completed: false },
  { key: "ilac", title: "Vitamin al", description: null, category: "Sağlık", color: "green", priority: "medium", dayOffset: 0, start: "09:00", end: null, completed: true },
  { key: "fatura", title: "Elektrik faturasını öde", description: null, category: "Kişisel", color: "pink", priority: "urgent", dayOffset: -2, start: null, end: null, completed: false },
  { key: "dolap", title: "Dolap düzenle", description: null, category: "Ev", color: "slate", priority: "low", dayOffset: -6, start: null, end: null, completed: false },
  { key: "kitap", title: "Kitabın 3. bölümünü oku", description: null, category: "Öğrenme", color: "blue", priority: "low", dayOffset: -1, start: "21:00", end: "21:30", completed: true },
  { key: "sunum", title: "Sunum taslağı", description: "Ekip toplantısı için", category: "İş", color: "purple", priority: "high", dayOffset: -3, start: "14:00", end: "15:30", completed: true },
  { key: "spor", title: "Spor salonu", description: null, category: "Sağlık", color: "green", priority: "medium", dayOffset: 1, start: "18:00", end: "19:00", completed: false },
  { key: "dis-hekimi", title: "Diş hekimi randevusu", description: null, category: "Sağlık", color: "blue", priority: "medium", dayOffset: 2, start: "14:00", end: "14:30", completed: false },
  { key: "planlama", title: "Proje planlama toplantısı", description: "Q1 hedefleri", category: "İş", color: "purple", priority: "high", dayOffset: 5, start: "09:30", end: "10:30", completed: false },
  { key: "dogum-gunu", title: "Ayşe'nin doğum günü hediyesi", description: null, category: "Sosyal", color: "pink", priority: "medium", dayOffset: 4, start: null, end: null, completed: false },
  { key: "tatil", title: "Tatil planı", description: null, category: "Kişisel", color: "orange", priority: "low", dayOffset: 7, start: null, end: null, completed: false },
];

/**
 * Görev RPC'lerinin (create_task_with_id, update_task_with_label) parametreleri. Saatsiz görev saatsiz yazılır:
 * `p_start_time`/`p_end_time` null; RPC başlangıcı da null bırakır (Lumi'nin görev aracı ve kişisel API saatsiz görevi
 * aynı biçimde yazar). Web formunda saatsiz görev yoktur (başlangıç boşaltılamaz) ve veri katmanı başlangıcı olmayan
 * görevi ekranda 09:00'da, bitişsiz gösterir (lib/features/tasks/mappers.ts); bu bir görüntüleme varsayılanıdır,
 * kayıt saatsizdir.
 */
export function seedTaskValues(task: SeedTask, due: DateKey) {
  return {
    p_title: task.title,
    p_description: task.description,
    p_category: task.category,
    p_color: task.color,
    p_priority: task.priority,
    p_due_date: due,
    p_start_time: task.start,
    p_end_time: task.end,
  };
}

/** Görev satırının seed'in karşılaştırdığı alanları (`tasks` tablosundan okunur; saatler timestamptz). */
export type SeedTaskRow = {
  title: string;
  due_date: string | null;
  start_time: string | null;
  end_time: string | null;
  description: string | null;
  priority: string;
};

const istanbulMinute = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Istanbul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** timestamptz → İstanbul "YYYY-MM-DD HH:MM" (RPC saati görevin gününe İstanbul saatiyle yazar); null → null. */
function istanbulLocal(value: string | null): string | null {
  if (!value) return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return value;
  const parts = istanbulMinute.formatToParts(new Date(ms));
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")} ${part("hour")}:${part("minute")}`;
}

/**
 * Var olan seed görevi örnekteki hâlinden ayrıldı mı: tarih, ad, not, öncelik ya da saat (başlangıç/bitiş, İstanbul
 * saatiyle ve görevin gününde). Ayrıldıysa seed `update_task_with_label` ile örneğe döndürür. Ör. saatsiz görev
 * arayüzden kaydedilince 09:00 alır (formda saatsiz görev yok); tekrar koşmak onu yine saatsiz yapar.
 */
export function seedTaskNeedsUpdate(row: SeedTaskRow, task: SeedTask, due: DateKey): boolean {
  const expectedTime = (time: string | null) => (time === null ? null : `${due} ${time}`);
  return (
    row.due_date !== due ||
    row.title !== task.title ||
    (row.description ?? null) !== (task.description?.trim() || null) ||
    row.priority !== task.priority ||
    istanbulLocal(row.start_time) !== expectedTime(task.start) ||
    istanbulLocal(row.end_time) !== expectedTime(task.end)
  );
}

export type SeedRecurring = {
  title: string;
  description: string | null;
  category: string;
  color: SeedTask["color"];
  priority: SeedTask["priority"];
  kind: "daily" | "weekly";
  /** ISO günleri (1 = Pazartesi); yalnız weekly. */
  weekdays: number[] | null;
  start: string | null;
  end: string | null;
};

/** Tekrar kuralları başlıklarıyla tanınır (kimlik alamazlar). */
export const SEED_RECURRING: readonly SeedRecurring[] = [
  { title: "Su iç ve esne", description: null, category: "Sağlık", color: "green", priority: "low", kind: "daily", weekdays: null, start: "11:00", end: null },
  { title: "Haftalık gözden geçirme", description: "Geçen haftaya bak, yeni haftayı planla", category: "Kişisel", color: "blue", priority: "medium", kind: "weekly", weekdays: [1, 4], start: "19:00", end: "19:30" },
];

// --- Beslenme -----------------------------------------------------------------------------------------------------

export const SEED_NUTRITION_PROFILE = {
  p_sex: "female",
  p_birth_date: "1994-05-12",
  p_height_cm: 168,
  p_activity_level: "moderate",
  p_goal: "maintain",
  p_kcal_target: 2000,
  p_protein_g_target: 100,
  p_carbs_g_target: 230,
  p_fat_g_target: 70,
  p_targets_overridden: false,
  p_water_ml_target: 2000,
} as const;

/** Öğün kalemlerinin `raw_input` işareti: seed kalemleri bununla tanınır. */
export const SEED_MEAL_RAW_INPUT = "Örnek veri (ajan test hesabı)";

export type SeedMealItem = {
  meal: "breakfast" | "lunch" | "dinner" | "snack";
  name: string;
  quantity: number | null;
  unit: string | null;
  grams: number | null;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  source: "manual";
};

const item = (meal: SeedMealItem["meal"], name: string, quantity: number | null, unit: string | null, grams: number | null, kcal: number, protein: number, carbs: number, fat: number): SeedMealItem => ({
  meal,
  name,
  quantity,
  unit,
  grams,
  kcal,
  protein_g: protein,
  carbs_g: carbs,
  fat_g: fat,
  source: "manual",
});

/** Gün (bugüne göre) → o günün kalemleri. Bugün yalnız kahvaltı ve öğle (gün sürüyor). */
export const SEED_MEAL_DAYS: ReadonlyArray<{ dayOffset: number; items: SeedMealItem[] }> = [
  {
    dayOffset: -2,
    items: [
      item("breakfast", "Yulaf ezmesi", 1, "kase", 60, 230, 8, 40, 4),
      item("breakfast", "Muz", 1, "adet", 120, 105, 1, 27, 0),
      item("lunch", "Tavuk sote", 1, "porsiyon", 250, 380, 35, 12, 20),
      item("lunch", "Bulgur pilavı", 1, "kase", 150, 230, 6, 45, 3),
      item("dinner", "Mercimek çorbası", 1, "kase", 250, 180, 10, 28, 4),
      item("dinner", "Çoban salata", 1, "kase", 200, 90, 2, 10, 5),
    ],
  },
  {
    dayOffset: -1,
    items: [
      item("breakfast", "Haşlanmış yumurta", 2, "adet", 100, 156, 13, 1, 11),
      item("breakfast", "Beyaz peynir", null, null, 30, 93, 5, 1, 8),
      item("breakfast", "Tam buğday ekmeği", 2, "dilim", 60, 150, 6, 26, 2),
      item("lunch", "Izgara köfte", 1, "porsiyon", 180, 420, 32, 6, 30),
      item("snack", "Elma", 1, "adet", 180, 95, 0, 25, 0),
      item("dinner", "Zeytinyağlı fasulye", 1, "porsiyon", 250, 220, 7, 25, 10),
    ],
  },
  {
    dayOffset: 0,
    items: [
      item("breakfast", "Menemen", 1, "porsiyon", 200, 250, 13, 8, 18),
      item("breakfast", "Simit", 1, "adet", 100, 280, 9, 50, 5),
      item("lunch", "Mercimek köftesi", 5, "adet", 150, 270, 10, 45, 6),
    ],
  },
];

/** Gün (bugüne göre) → bardak (ml). Kimlikler `seedId(user, "water", tarih, sıra)`. */
export const SEED_WATER_DAYS: ReadonlyArray<{ dayOffset: number; amounts: number[] }> = [
  { dayOffset: -2, amounts: [250, 500, 500, 250] },
  { dayOffset: -1, amounts: [500, 250, 250] },
  { dayOffset: 0, amounts: [250, 250] },
];

/** Bir günde en çok bu kadar seed su kaydı (reset tanıma döngüsünün üst sınırı). */
export const SEED_WATER_MAX_PER_DAY = 8;

export function seedWaterId(userId: string, day: DateKey, index: number) {
  return seedId(userId, "water", day, index);
}

/** Seed su kaydı mı: kimlik o günün seed kimliklerinden biri. */
export function isSeedWaterLog(userId: string, row: { id: string; logged_on: string }) {
  for (let index = 0; index < SEED_WATER_MAX_PER_DAY; index += 1) {
    if (seedWaterId(userId, row.logged_on as DateKey, index) === row.id) return true;
  }
  return false;
}

export const SEED_WEIGHT_DAY_OFFSETS: readonly number[] = [-6, -3, 0];

/** Tarihe bağlı deterministik kilo (64.0–65.2): seed kaydı değerinden tanınır. */
export function seedWeightFor(day: DateKey) {
  return Math.round((64 + (dayNumber(day) % 13) / 10) * 10) / 10;
}

export function isSeedWeightLog(row: { logged_on: string; weight_kg: number | string }) {
  return Math.abs(Number(row.weight_kg) - seedWeightFor(row.logged_on as DateKey)) < 0.05;
}

type SeedIngredient = {
  name: string;
  quantity: number | null;
  unit: string | null;
  grams: number | null;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
};

/** Tarif ve kayıtlı öğün adlarıyla tanınır (kullanıcı başına ad tekildir). */
export const SEED_RECIPE: { p_name: string; p_servings: number; p_unit: string; p_total_grams: number; p_ingredients: SeedIngredient[] } = {
  p_name: "Örnek mercimek çorbası",
  p_servings: 4,
  p_unit: "kase",
  p_total_grams: 1200,
  p_ingredients: [
    { name: "Kırmızı mercimek", quantity: 1, unit: "su bardağı", grams: 200, kcal: 680, protein_g: 48, carbs_g: 116, fat_g: 2 },
    { name: "Kuru soğan", quantity: 1, unit: "adet", grams: 100, kcal: 40, protein_g: 1, carbs_g: 9, fat_g: 0 },
    { name: "Havuç", quantity: 1, unit: "adet", grams: 80, kcal: 33, protein_g: 1, carbs_g: 8, fat_g: 0 },
    { name: "Tereyağı", quantity: 1, unit: "yemek kaşığı", grams: 20, kcal: 147, protein_g: 0, carbs_g: 0, fat_g: 16 },
  ],
};

export const SEED_SAVED_MEAL: { p_name: string; p_items: SeedIngredient[] } = {
  p_name: "Örnek kahvaltı tabağı",
  p_items: [
    { name: "Haşlanmış yumurta", quantity: 2, unit: "adet", grams: 100, kcal: 156, protein_g: 13, carbs_g: 1, fat_g: 11 },
    { name: "Beyaz peynir", quantity: null, unit: null, grams: 30, kcal: 93, protein_g: 5, carbs_g: 1, fat_g: 8 },
    { name: "Domates", quantity: 1, unit: "adet", grams: 100, kcal: 18, protein_g: 1, carbs_g: 4, fat_g: 0 },
    { name: "Tam buğday ekmeği", quantity: 1, unit: "dilim", grams: 30, kcal: 75, protein_g: 3, carbs_g: 13, fat_g: 1 },
  ],
};

// --- Ayarlar ------------------------------------------------------------------------------------------------------

/** Open-Meteo/GeoNames İstanbul (il merkezi); koordinat 2 ondalık. */
export const SEED_WEATHER = {
  p_place_id: 745044,
  p_name: "İstanbul",
  p_latitude: 41.01,
  p_longitude: 28.95,
  p_region: "İstanbul",
  p_country_code: "TR",
} as const;

export function isSeedWeather(row: { place_id: number | string; name: string }) {
  return Number(row.place_id) === SEED_WEATHER.p_place_id && row.name === SEED_WEATHER.p_name;
}

/** Bellek belgesi (sabit başlıklı biçim: apps/web/lib/ai/memory/document.ts). Tam metinle tanınır. */
export const SEED_MEMORY = [
  "## İletişim",
  "- Kısa ve net cevapları seviyor.",
  "",
  "## Tercihler",
  "- Sabahları odaklı çalışmayı tercih ediyor.",
  "",
  "## Hedefler",
  "- Haftada üç gün yürüyüş yapmak.",
].join("\n");

/** Onboarding: tek taslak kimliğiyle idempotent (`complete_onboarding`). */
export const SEED_ONBOARDING_ANSWERS = {
  aiTone: "friend",
  supportStyle: "starter_step",
  planningStyle: "top_three",
  motivationDriver: "small_progress",
  proactivityLevel: "balanced",
  mainStruggle: "too_many_tasks",
} as const;

export const SEED_ONBOARDING_PREVIEW: { title: string; bullets: string[]; firstTaskSuggestion: string } = {
  title: "Günün en önemli üç işine odaklan",
  bullets: ["Her sabah üç öncelik seç", "Büyük işleri küçük adımlara böl"],
  firstTaskSuggestion: "Bugünün üç önceliğini yaz",
};
