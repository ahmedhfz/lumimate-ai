// Gerçek hesapta öğün kaydı yok: dolu gün, hafta, kayıtlılar ve Lumi sonucu OKUMA cevaplarını değiştirerek (ya da model
// ucunu sahte cevapla doldurarak) üretilir. Hiçbir istek modele ya da yazma ucuna iletilmez: /api/nutrition/parse daima
// route.fulfill ile cevaplanır (continue/fetch yok). Okuma RPC'leri gerçek cevaptan alınıp yamanır (route.fetch, salt okuma).

import { randomUUID } from "node:crypto";
import type { Page, Route } from "@playwright/test";

export function istanbulToday(offsetDays = 0) {
  const now = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(now);
}

type Meal = "breakfast" | "lunch" | "dinner" | "snack";
type Row = [Meal, string, number | null, string | null, number | null, number, number, number, number, string?];

// [öğün, ad, miktar, birim, gram, kcal, protein, karb, yağ, fat_level]
const FULL_DAY: Row[] = [
  ["breakfast", "Haşlanmış yumurta", 3, "adet", 150, 233, 18.9, 1.7, 15.9],
  ["breakfast", "Tam buğday ekmeği", 2, "dilim", 70, 172, 8.4, 29.1, 2.3],
  ["breakfast", "Beyaz peynir (tam yağlı)", 40, "g", 40, 124, 7.2, 0.8, 10.1],
  ["breakfast", "Siyah zeytin", 10, "adet", 35, 81, 0.6, 2.1, 7.9],
  ["breakfast", "Domates ve salatalık", 150, "g", 150, 27, 1.2, 5.4, 0.3],
  ["lunch", "Ev yapımı zeytinyağlı taze fasulye, bol soğanlı ve domatesli (anneannemin tarifi)", 1, "porsiyon", 250, 255, 5.5, 21, 17.5, "more"],
  ["lunch", "Bulgur pilavı", 1, "kase", 200, 336, 8.6, 61.2, 6.8],
  ["lunch", "Ayran", 1, "bardak", 250, 95, 6.3, 7.3, 4.5],
  ["snack", "Muz", 1, "adet", 120, 107, 1.3, 27.4, 0.4],
  ["snack", "Çiğ badem", 30, "g", 30, 174, 6.4, 6.5, 15],
  ["dinner", "Izgara tavuk göğsü", 250, "g", 250, 413, 77.5, 0, 9],
  ["dinner", "Fırında patates", 200, "g", 200, 186, 4.2, 42, 0.3],
  ["dinner", "Mevsim salatası (zeytinyağlı)", 180, "g", 180, 147, 1.8, 9.2, 12.1],
  ["dinner", "Süzme yoğurt", 150, "g", 150, 95, 5.2, 6, 5.5],
];

const OVER_EXTRA: Row[] = [["dinner", "Künefe (antep fıstıklı, kaymaklı)", 1, "porsiyon", 180, 780, 14, 85, 42]];

const MEAL_TIMES: Record<Meal, string> = { breakfast: "05:12", lunch: "09:47", snack: "13:05", dinner: "16:58" };

export type DayVariant = "dolu" | "fazla";

function round1(value: number) {
  return Math.round(value * 10) / 10;
}

export function buildDay(base: Record<string, unknown>, dayKey: string, variant: DayVariant) {
  const rows = variant === "fazla" ? [...FULL_DAY, ...OVER_EXTRA] : FULL_DAY;
  const entries = rows.map(([meal, name, quantity, unit, grams, kcal, protein, carbs, fat, fatLevel]) => {
    const at = `${dayKey}T${MEAL_TIMES[meal]}:00.000+00:00`;
    return {
      id: randomUUID(),
      eaten_on: dayKey,
      meal,
      name,
      quantity,
      unit,
      grams,
      kcal,
      protein_g: protein,
      carbs_g: carbs,
      fat_g: fat,
      source: "ai",
      raw_input: null,
      food_id: null,
      fat_level: fatLevel ?? null,
      created_at: at,
      updated_at: at,
    };
  });
  const sum = (list: typeof entries) => ({
    kcal: Math.round(list.reduce((acc, entry) => acc + entry.kcal, 0)),
    protein_g: round1(list.reduce((acc, entry) => acc + entry.protein_g, 0)),
    carbs_g: round1(list.reduce((acc, entry) => acc + entry.carbs_g, 0)),
    fat_g: round1(list.reduce((acc, entry) => acc + entry.fat_g, 0)),
  });
  const meals = (["breakfast", "lunch", "dinner", "snack"] as Meal[]).map((meal) => {
    const list = entries.filter((entry) => entry.meal === meal);
    return { meal, ...sum(list), entry_count: list.length };
  });
  return {
    ...base,
    entries,
    meals,
    totals: { ...sum(entries), entry_count: entries.length },
    water_ml: 1750,
    water_logs: Array.from({ length: 7 }, (_, index) => ({
      id: randomUUID(),
      amount_ml: 250,
      created_at: `${dayKey}T0${index + 4}:30:00.000+00:00`,
    })),
    weight_kg: 114.6,
    latest_weight: { logged_on: dayKey, weight_kg: 114.6 },
  };
}

const WEEK_KCAL = [1980, 2710, 2240, 3120, 1650, 2380, 2445];
const WEEK_WEIGHT = [115.4, null, 115.0, null, 114.9, null, 114.6];

export type FakeReads = {
  /** Bu günlerin get_nutrition_day cevabı dolu öğünlerle yamanır. */
  filledDays?: Record<string, DayVariant>;
  /** get_nutrition_week satırları dolu (bugün ve öncesi). */
  fillWeek?: boolean;
  /** Profil yok (hedefler kurulmamış). */
  noProfile?: boolean;
  /** get_nutrition_day 500 döner. */
  dayError?: boolean;
  /** get_nutrition_day bu kadar ms gecikir. */
  dayDelayMs?: number;
  /** Kayıtlılar, son yenenler, tarifler, paketli ürünler. */
  library?: boolean;
  /** Kilo kayıtları (hafta kilo kartı). */
  weights?: boolean;
};

async function jsonFrom(route: Route) {
  const response = await route.fetch();
  return { response, body: await response.json() };
}

export async function installFakeReads(page: Page, opts: FakeReads) {
  const today = istanbulToday();
  await page.route("**/rest/v1/rpc/get_nutrition_day", async (route) => {
    if (opts.dayDelayMs) await new Promise((resolve) => setTimeout(resolve, opts.dayDelayMs));
    if (opts.dayError) {
      return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ code: "XX000", message: "denetim: sahte okuma hatası", details: null, hint: null }) });
    }
    const day = JSON.parse(route.request().postData() || "{}").p_day as string;
    const { response, body } = await jsonFrom(route);
    let patched = body;
    if (opts.filledDays?.[day]) patched = buildDay(body, day, opts.filledDays[day]);
    if (opts.noProfile) patched = { ...patched, profile: null, latest_weight: null };
    return route.fulfill({ response, json: patched });
  });
  await page.route("**/rest/v1/rpc/get_nutrition_week", async (route) => {
    const { response, body } = await jsonFrom(route);
    if (!opts.fillWeek || !Array.isArray(body)) return route.fulfill({ response, json: body });
    const rows = (body as Array<Record<string, unknown>>).map((row, index) => {
      if (String(row.day) > today) return row;
      const kcal = row.day === today && opts.filledDays?.[today] ? (opts.filledDays[today] === "fazla" ? 3225 : 2445) : WEEK_KCAL[index % 7];
      return { ...row, kcal, entry_count: 9, protein_g: round1(kcal * 0.055), carbs_g: round1(kcal * 0.11), fat_g: round1(kcal * 0.035), water_ml: 1250 + index * 150, weight_kg: WEEK_WEIGHT[index % 7] };
    });
    return route.fulfill({ response, json: rows });
  });
  if (opts.weights || opts.fillWeek) {
    await page.route("**/rest/v1/weight_logs?*", async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      const rows = Array.from({ length: 10 }, (_, index) => ({
        logged_on: istanbulToday(-(9 - index) * 2),
        weight_kg: round1(116.2 - index * 0.18),
      }));
      return route.fulfill({ status: 200, contentType: "application/json", json: rows });
    });
  }
  if (opts.library) {
    await page.route("**/rest/v1/meal_entries?select=name%2Cgrams*", async (route) => {
      const rows: unknown[] = [];
      const days = [istanbulToday(-1), istanbulToday(-2), istanbulToday(-3)];
      days.forEach((day, dayIndex) => {
        FULL_DAY.forEach(([meal, name, quantity, unit, grams, kcal, protein, carbs, fat], index) => {
          if ((index + dayIndex) % 2 === 0)
            rows.push({ name, grams, unit, quantity, kcal, protein_g: protein, carbs_g: carbs, fat_g: fat, food_id: null, eaten_on: day, meal });
        });
      });
      return route.fulfill({ status: 200, contentType: "application/json", json: rows });
    });
    await page.route("**/rest/v1/foods?*source=eq.recipe*", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        json: [
          { id: randomUUID(), name: "Annemin mercimek çorbası", kcal: 168, protein_g: 8.9, carbs_g: 24.1, fat_g: 4.2, serving_grams: 300, recipe_servings: 6, recipe_unit: "kase", recipe_total_grams: 1800 },
          { id: randomUUID(), name: "Fırında sebzeli tavuk baget, patatesli ve biberli (büyük tepsi)", kcal: 512, protein_g: 38.5, carbs_g: 31, fat_g: 26.4, serving_grams: 350, recipe_servings: 4, recipe_unit: "porsiyon", recipe_total_grams: 1400 },
          { id: randomUUID(), name: "Kıymalı börek", kcal: 286, protein_g: 11.2, carbs_g: 24.5, fat_g: 15.8, serving_grams: 120, recipe_servings: 12, recipe_unit: "dilim", recipe_total_grams: 1440 },
        ],
      }),
    );
    await page.route("**/rest/v1/foods?*source=neq.recipe*", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        json: Array.from({ length: 7 }, (_, index) => ({
          id: randomUUID(),
          name: ["Sütaş Ayran 300 ml", "Ülker Çikolatalı Gofret", "Eti Burçak Bisküvi (Tam Tahıllı, Şekersiz Sütlü Kakaolu Yeni Seri)", "Pınar Light Süt", "Torku Banada", "Activia Yoğurt Çilekli", "Tadım Karışık Kuruyemiş"][index],
          aliases: [],
          barcode: `86900000000${index}`,
          serving_description: ["1 şişe (300 ml)", "1 paket (36 g)", "2 adet (25 g)", "1 bardak (200 ml)", "1 porsiyon (20 g)", "1 kase (100 g)", "1 avuç (30 g)"][index],
          serving_grams: [300, 36, 25, 200, 20, 100, 30][index],
          kcal: [114, 192, 118, 92, 108, 98, 186][index],
          protein_g: [5.1, 2.3, 2.1, 6.2, 1.1, 3.8, 6.2][index],
          carbs_g: [7.5, 22.8, 16.4, 9.4, 11.8, 13.1, 6.4][index],
          fat_g: [6.3, 10.2, 4.8, 3.2, 6.2, 3.1, 15.9][index],
          source: "barcode",
        })),
      }),
    );
    await page.route("**/rest/v1/saved_meals?*", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        json: [
          {
            id: randomUUID(),
            name: "Hafta içi kahvaltım",
            saved_meal_items: FULL_DAY.slice(0, 5).map(([, name, quantity, unit, grams, kcal, protein, carbs, fat], position) => ({ position, name, quantity, unit, grams, kcal, protein_g: protein, carbs_g: carbs, fat_g: fat, food_id: null })),
          },
          {
            id: randomUUID(),
            name: "Spor sonrası protein öğünü (tavuk, pilav, yoğurt ve salata)",
            saved_meal_items: [FULL_DAY[10], FULL_DAY[6], FULL_DAY[13], FULL_DAY[12]].map(([, name, quantity, unit, grams, kcal, protein, carbs, fat], position) => ({ position, name, quantity, unit, grams, kcal, protein_g: protein, carbs_g: carbs, fat_g: fat, food_id: null })),
          },
        ],
      }),
    );
    await page.route("**/rest/v1/recipe_ingredients?*", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        json: [
          { name: "Kırmızı mercimek", quantity: 2, unit: "su bardağı", grams: 360, kcal: 1260, protein_g: 86, carbs_g: 216, fat_g: 4, food_id: null, estimated: false },
          { name: "Soğan", quantity: 1, unit: "adet", grams: 110, kcal: 44, protein_g: 1.2, carbs_g: 10, fat_g: 0.1, food_id: null, estimated: true },
          { name: "Tereyağı", quantity: 2, unit: "yemek kaşığı", grams: 28, kcal: 201, protein_g: 0.2, carbs_g: 0, fat_g: 22.7, food_id: null, estimated: false },
        ],
      }),
    );
  }
}

// ---------- Lumi ayrıştırma (model ucu) sahte cevapları: asla gerçek uca gitmez ----------

const per100 = (kcal: number, protein: number, carbs: number, fat: number) => ({ kcal, protein_g: protein, carbs_g: carbs, fat_g: fat });

function item(meal: Meal, name: string, quantity: number | null, unit: string | null, grams: number | null, kcal: number, p: number, c: number, f: number, extra: Record<string, unknown> = {}) {
  return {
    meal,
    name,
    quantity,
    unit,
    grams,
    kcal,
    protein_g: p,
    carbs_g: c,
    fat_g: f,
    confidence: 0.8,
    library_food_id: null,
    usda_query: null,
    added_fat_g: null,
    value_source: "estimate",
    reference: null,
    alternatives: [],
    ...extra,
  };
}

const EGG_REF = { id: "sr173424", name: "Yumurta, haşlanmış", per100: per100(155, 12.6, 1.1, 10.6) };

export const PARSE_MAIN = {
  kind: "meal",
  items: [
    item("breakfast", "Menemen", 1, "porsiyon", 250, 290, 14, 12, 21, { added_fat_g: 10, usda_query: "Eggs scrambled with tomato and pepper" }),
    item("breakfast", "Haşlanmış yumurta", 3, "adet", 150, 233, 18.9, 1.7, 15.9, {
      value_source: "reference",
      usda_query: "Egg, whole, cooked, hard-boiled",
      reference: EGG_REF,
      alternatives: [
        EGG_REF,
        { id: "sr2", name: "Yumurta, rafadan (az pişmiş)", per100: per100(143, 12.5, 0.7, 9.5) },
        { id: "sr3", name: "Yumurta, tavada tereyağında pişmiş (sahanda)", per100: per100(196, 13.6, 0.8, 15.3) },
      ],
    }),
    item("breakfast", "Kaşarlı ve sucuklu tost (beyaz ekmekle, tereyağında kızartılmış)", 1, "adet", 180, 612, 27.5, 48, 34.5, { added_fat_g: 8, confidence: 0.55 }),
    item("breakfast", "Çay (şekerli)", 2, "bardak", 200, 40, 0, 10, 0),
    item("breakfast", "Portakal suyu (taze sıkılmış)", 1, "bardak", 250, 112, 1.7, 26, 0.5, {
      value_source: "reference",
      reference: { id: "sr4", name: "Portakal suyu, taze", per100: per100(45, 0.7, 10.4, 0.2) },
      alternatives: [],
    }),
  ],
  notes: "Menemen ve tostta yağ miktarını bilmediğim için normal yağ varsaydım; aşağıdan değiştirebilirsin. Saat sabah olduğu için kahvaltıya ekledim.",
};

export const PARSE_MIXED = {
  kind: "meal",
  items: [
    item("breakfast", "Simit", 1, "adet", 120, 333, 10.8, 60.6, 5.4),
    item("lunch", "Mercimek çorbası", 1, "kase", 300, 168, 8.9, 24.1, 4.2),
    item("lunch", "Tavuk döner dürüm (lavaşta, bol soslu)", 1, "adet", 350, 820, 42, 78, 36),
  ],
  notes: null,
};

export const PARSE_DUPLICATE = { kind: "meal", items: [item("lunch", "Mercimek çorbası", 1, "kase", 300, 168, 8.9, 24.1, 4.2)], notes: null };

export const PARSE_PLATE = {
  kind: "plate",
  items: [
    item("lunch", "Izgara köfte", 6, "adet", 180, 450, 36, 6, 31, { grams_estimated: true }),
    item("lunch", "Pirinç pilavı", 1, "porsiyon", 160, 208, 3.8, 45, 2.4, { added_fat_g: 6 }),
    item("lunch", "Közlenmiş biber ve domates", 1, "porsiyon", 90, 32, 1.1, 6.4, 0.3),
    item("lunch", "Piyaz (kuru fasulye salatası, soğanlı ve sirkeli)", 1, "kase", 150, 186, 9, 22, 7.5),
  ],
  notes: "Gramlar fotoğraftan tahmin edildi.",
};

/** /api/nutrition/parse daima burada cevaplanır; sıradaki cevap kuyruktan, boşsa son cevap. */
export async function installFakeParse(page: Page, queue: unknown[], delayMs = 0) {
  const pending = [...queue];
  let last = queue.at(-1);
  await page.route("**/api/nutrition/parse", async (route) => {
    if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
    const next = pending.shift() ?? last;
    last = next;
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(next) });
  });
}
