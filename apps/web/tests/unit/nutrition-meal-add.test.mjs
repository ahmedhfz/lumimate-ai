import assert from "node:assert/strict";
import test from "node:test";

import {
  composeAddLabel,
  composeDuplicates,
  composeSlotView,
  draftStorageKey,
  fromLibraryHit,
  fromParsedItem,
  fromRecentFood,
  fromReferenceHit,
  itemTotals,
  mergeComposeItems,
  parseStoredDraft,
  pickRecentMeals,
  quickPortions,
  referencePortions,
  slotAfterAdding,
  splitRawName,
  toComposeEntries,
} from "../../lib/features/nutrition/meal-compose.ts";
import { getReferenceIndex } from "../../lib/nutrition-reference/dataset.ts";
import { buildReferenceIndex, searchReference } from "../../lib/nutrition-reference/search.ts";

// "Öğün ekle" UX turu: öğün etiketinin tek kaynağı, çiğ varyant sıralaması, hızlı porsiyonlar, mükerrer kalem,
// "Son öğünler" ve sessionStorage taslağı.

const RICE_COOKED = { id: "r-cooked", name: "Pirinç, beyaz, haşlanmış", per100: { kcal: 130, protein_g: 2.7, carbs_g: 28.2, fat_g: 0.3 }, portions: [{ label: "1 cup", grams: 158 }] };
const RICE_RAW = { id: "r-raw", name: "Pirinç, beyaz, çiğ", per100: { kcal: 365, protein_g: 7.1, carbs_g: 80, fat_g: 0.7 }, portions: [{ label: "1 cup", grams: 185 }] };

function parsed(overrides = {}) {
  return {
    meal: "lunch",
    name: "Lahmacun",
    quantity: 1,
    unit: "adet",
    grams: 180,
    kcal: 380,
    protein_g: 15,
    carbs_g: 50,
    fat_g: 13,
    confidence: 0.9,
    library_food_id: null,
    usda_query: null,
    value_source: "estimate",
    reference: null,
    alternatives: [],
    ...overrides,
  };
}

// ---------- Arama sıralaması ----------

// Satır biçimi: [id, en, tr, aliases, kcal, protein, carbs, fat, portions]
const LOCAL_ROWS = [
  ["rice-raw", "Rice, white, long-grain, raw", "Pirinç, beyaz, çiğ", ["çiğ pirinç"], 365, 7.1, 80, 0.7, []],
  ["rice-boiled", "Rice, white, cooked", "Pirinç, beyaz, haşlanmış", ["haşlanmış pirinç"], 130, 2.7, 28, 0.3, []],
  ["egg-raw", "Egg, whole, raw, fresh", "Yumurta, çiğ", ["yumurta", "çiğ yumurta"], 143, 12.6, 0.7, 9.5, []],
  ["egg-boiled", "Egg, whole, cooked, hard-boiled", "Yumurta, haşlanmış", ["katı yumurta"], 155, 12.6, 1.1, 10.6, []],
  ["egg-benedict", "Egg, Benedict", "Yumurta, Benedict", [], 288, 13, 15, 19, []],
  ["tomato-raw", "Tomatoes, red, ripe, raw", "Domates, çiğ", ["domates"], 18, 0.9, 3.9, 0.2, []],
  ["tomato-cooked", "Tomatoes, red, ripe, cooked", "Domates, pişmiş", [], 18, 1, 4, 0.1, []],
  ["almond-raw", "Nuts, almonds, raw", "Badem, çiğ", ["çiğ badem"], 579, 21, 22, 50, []],
  ["almond-roasted", "Nuts, almonds, dry roasted", "Badem, kavrulmuş", [], 598, 21, 21, 53, []],
  ["cigkofte", "Bulgur patties, raw style", "Çiğ köfte", [], 180, 5, 30, 4, []],
];

test("searchReference: suyla pişen ve çiğ yenmeyen gıdanın çiğ hâli pişmiş kardeşinin arkasına düşer", () => {
  const index = buildReferenceIndex(LOCAL_ROWS);
  // Kuru/pişmiş kalori oranı (365 → 130): pişmiş önce.
  assert.deepEqual(searchReference(index, "pirinç").map((food) => food.id), ["rice-boiled", "rice-raw"]);
  // Yumurta çiğ yenmez: "yumurta" takma adı çiğ kayıtta olsa da pişmiş önce; takma ad ailenin adıdır, pişmiş kardeşe geçer.
  const eggs = searchReference(index, "yumurta").map((food) => food.id);
  assert.equal(eggs[0], "egg-boiled");
  assert.equal(eggs.at(-1), "egg-raw");
  // Sorgu "çiğ" diyorsa sıra değişmez.
  assert.deepEqual(searchReference(index, "pirinç çiğ").map((food) => food.id), ["rice-raw"]);
  assert.equal(searchReference(index, "çiğ yumurta")[0].id, "egg-raw");
});

test("searchReference: çiğ yenen sebze ve kuruyemiş ile adı 'Çiğ' ile başlayan yemek geri düşmez", () => {
  const index = buildReferenceIndex(LOCAL_ROWS);
  assert.equal(searchReference(index, "domates")[0].id, "tomato-raw");
  assert.equal(searchReference(index, "badem")[0].id, "almond-raw", "kavrulmuşla aynı kalori: kural dışı, alfabetik sıra");
  assert.equal(searchReference(index, "çiğ köfte")[0].id, "cigkofte");
});

test("searchReference gerçek veride yaygın pişmiş formu öne alır", () => {
  const real = getReferenceIndex();
  const first = (query) => searchReference(real, query)[0].tr;
  assert.equal(first("pirinç"), "Pirinç, beyaz, haşlanmış");
  assert.equal(first("yumurta"), "Yumurta, haşlanmış");
  assert.equal(first("bulgur"), "Bulgur, haşlanmış");
  assert.equal(first("mercimek"), "Mercimek, haşlanmış");
  assert.equal(first("tavuk göğsü"), "Tavuk göğsü, haşlanmış");
  assert.match(first("kıyma"), /^Dana kıyma, /);
  assert.doesNotMatch(first("kıyma"), /çiğ/);
  assert.equal(first("domates"), "Domates, çiğ", "salatalık domates çiğ yenir");
  assert.equal(first("pirinç çiğ"), "Pirinç, beyaz, çiğ");
  // Çiğ hâller listede kalır (arkada), rozetle gösterilir.
  assert.ok(searchReference(real, "pirinç").some((food) => food.tr === "Pirinç, beyaz, çiğ"));
});

// ---------- Çiğ rozeti ve hızlı porsiyonlar ----------

test("splitRawName virgülle ayrılan 'çiğ' bölümünü rozete ayırır", () => {
  assert.deepEqual(splitRawName("Pirinç, beyaz, çiğ"), { base: "Pirinç, beyaz", raw: true });
  assert.deepEqual(splitRawName("Mercimek, kuru, çiğ"), { base: "Mercimek, kuru", raw: true });
  assert.deepEqual(splitRawName("Yumurta, haşlanmış"), { base: "Yumurta, haşlanmış", raw: false });
  assert.deepEqual(splitRawName("Çiğ köfte"), { base: "Çiğ köfte", raw: false });
});

test("referencePortions yalnız Türkçe karşılığı açık USDA porsiyonlarını, kaşığı son çare olarak verir", () => {
  assert.deepEqual(referencePortions([{ label: "1 cup", grams: 158 }]), [{ label: "1 bardak", grams: 158 }]);
  assert.deepEqual(
    referencePortions([
      { label: "1 cup, chopped", grams: 136 },
      { label: "1 tbsp", grams: 8.5 },
      { label: "1 large", grams: 50 },
    ]),
    [{ label: "1 büyük boy", grams: 50 }],
    "yumurtada kaşık değil adet",
  );
  assert.deepEqual(referencePortions([{ label: "1 tbsp", grams: 13.5 }]), [{ label: "1 yemek kaşığı", grams: 14 }], "yağda kaşık");
  assert.deepEqual(
    referencePortions([
      { label: "1 small", grams: 165 },
      { label: "1 medium", grams: 200 },
      { label: "1 large", grams: 242 },
    ]),
    [
      { label: "1 orta boy", grams: 200 },
      { label: "1 büyük boy", grams: 242 },
    ],
  );
  assert.deepEqual(referencePortions([{ label: "1 stalk, large (11\"-12\" long)", grams: 280 }]), []);
});

test("quickPortions: genel besinde porsiyon ve 100/150/200 g (yakın olan atılır), kütüphanede ½/1/2 porsiyon", () => {
  const rice = fromReferenceHit(RICE_COOKED, "r1");
  assert.equal(rice.grams, 100);
  assert.deepEqual(
    quickPortions(rice).map((portion) => [portion.label, portion.grams]),
    [
      ["100 g", 100],
      ["1 bardak", 158],
      ["200 g", 200],
    ],
    "158 g'lık bardak 150 g'a %15'ten yakın: 150 g atılır",
  );
  assert.deepEqual(
    quickPortions(fromReferenceHit({ ...RICE_COOKED, portions: [] }, "r2")).map((portion) => portion.grams),
    [100, 150, 200],
  );

  const soup = { id: "f1", name: "Mercimek çorbası", serving_description: "1 kase", serving_grams: 250, kcal: 150, protein_g: 9, carbs_g: 20, fat_g: 4 };
  assert.deepEqual(
    quickPortions(fromLibraryHit(soup, "l1")).map((portion) => [portion.label, portion.grams]),
    [
      ["½ porsiyon", 125],
      ["1 porsiyon", 250],
      ["2 porsiyon", 500],
    ],
  );
  assert.deepEqual(quickPortions(fromLibraryHit({ ...soup, serving_grams: null }, "l2")), [], "gramı bilinmeyen porsiyonda çip yok");
});

// ---------- Öğün etiketi: tek doğruluk kaynağı ----------

test("öğün: tek öğünlü AI sonucu seçili öğünü Lumi'nin seçimine çeker, elle seçim kazanır", () => {
  const lunch = fromParsedItem(parsed({ meal: "lunch" }), "k1");
  const searched = fromReferenceHit(RICE_COOKED, "k2");

  assert.equal(slotAfterAdding("snack", false, [lunch]), "lunch");
  assert.equal(slotAfterAdding("snack", true, [lunch]), "snack", "elle seçilmiş öğün değişmez");
  assert.equal(slotAfterAdding("snack", false, [searched]), "snack", "öğünü olmayan kalem öğünü değiştirmez");
  const breakfast = fromParsedItem(parsed({ meal: "breakfast", name: "Yumurta" }), "k3");
  assert.equal(slotAfterAdding("snack", false, [breakfast, lunch]), "snack", "karışık sonuç seçimi değiştirmez");
});

test("öğün: düğme etiketi ve çip kaydın gerçekte yazıldığı öğünü söyler (kamera 'Ara öğüne ekle' hatası)", () => {
  // Kamera: panelde ara öğün seçili (saatten), tabak fotoğrafında AI öğle dedi. Eskiden düğme "Ara öğüne ekle" yazıp
  // kalemleri öğleye kaydediyordu.
  const plate = [fromParsedItem(parsed({ meal: "lunch", name: "Pilav" }), "c1"), fromParsedItem(parsed({ meal: "lunch", name: "Tavuk" }), "c2")];
  const target = slotAfterAdding("snack", false, plate);
  assert.equal(composeAddLabel(plate, target, false), "Öğle yemeğine ekle");
  assert.deepEqual(new Set(toComposeEntries(plate, target, false).map((entry) => entry.meal)), new Set(["lunch"]));
  assert.deepEqual(composeSlotView(plate, target, false), { selected: "lunch", lumi: ["lunch"] });

  // Aynı durumda etiket hesabı seçili öğünü hiç değiştirmeseydi bile yazılacak öğünü söyler.
  assert.equal(composeAddLabel(plate, "snack", false), "Öğle yemeğine ekle");
  assert.deepEqual(composeSlotView(plate, "snack", false).selected, "lunch");

  // Karışık: "Öğünlerine ekle", hiçbir çip seçili değil, iki öğün Lumi işaretli.
  const mixed = [fromParsedItem(parsed({ meal: "breakfast", name: "Yumurta" }), "k1"), fromParsedItem(parsed({ meal: "lunch" }), "k2")];
  assert.equal(composeAddLabel(mixed, "dinner", false), "Öğünlerine ekle");
  assert.deepEqual(composeSlotView(mixed, "dinner", false), { selected: null, lumi: ["breakfast", "lunch"] });

  // Elle seçim: hepsi o öğüne, işaret yok.
  assert.equal(composeAddLabel(mixed, "dinner", true), "Akşam yemeğine ekle");
  assert.deepEqual(composeSlotView(mixed, "dinner", true), { selected: "dinner", lumi: [] });

  // Boş taslak: seçili öğün.
  assert.equal(composeAddLabel([], "snack", false), "Ara öğüne ekle");
  assert.deepEqual(composeSlotView([], "snack", false), { selected: "snack", lumi: [] });
});

// ---------- Mükerrer kalem ----------

test("composeDuplicates aynı referansı, kütüphane kalemini ya da adı aynı öğünde yakalar", () => {
  const first = fromReferenceHit(RICE_RAW, "k1");
  const second = { ...fromReferenceHit(RICE_RAW, "k2"), grams: 80 };
  const otherName = fromParsedItem(parsed({ meal: null, name: "pirinç  beyaz çiğ", reference: null }), "k3");
  const cooked = fromReferenceHit(RICE_COOKED, "k4");

  assert.deepEqual(composeDuplicates([first, cooked, second], "lunch", false), [{ key: "k2", of: "k1", mergeable: true }]);
  // Ad Türkçe katlamayla aynı ama değerler farklı (AI tahmini): vurgulanır, birleştirilmez.
  assert.deepEqual(composeDuplicates([first, otherName], "lunch", false), [{ key: "k3", of: "k1", mergeable: false }]);
  // "Ayrı kalsın" denen kalem sayılmaz.
  assert.deepEqual(composeDuplicates([first, second], "lunch", false, new Set(["k2"])), []);

  // Farklı öğünlere yazılan aynı yiyecek mükerrer değildir; elle tek öğün seçilince olur.
  const breakfastEgg = fromParsedItem(parsed({ meal: "breakfast", name: "Yumurta" }), "e1");
  const lunchEgg = fromParsedItem(parsed({ meal: "lunch", name: "Yumurta" }), "e2");
  assert.deepEqual(composeDuplicates([breakfastEgg, lunchEgg], "snack", false), []);
  assert.equal(composeDuplicates([breakfastEgg, lunchEgg], "snack", true).length, 1);

  // Kütüphane kalemi kimlikle.
  const soup = { id: "f1", name: "Mercimek çorbası", serving_description: "1 kase", serving_grams: 250, kcal: 150, protein_g: 9, carbs_g: 20, fat_g: 4 };
  const recent = fromRecentFood({ name: "Ev çorbası", grams: 250, unit: "g", quantity: null, kcal: 150, protein_g: 9, carbs_g: 20, fat_g: 4, food_id: "f1" }, "k9");
  assert.deepEqual(composeDuplicates([fromLibraryHit(soup, "k8"), recent], "lunch", false), [{ key: "k9", of: "k8", mergeable: true }]);
});

test("mergeComposeItems gramları ya da porsiyonları toplar, ilk kalemin kimliği kalır", () => {
  const first = fromReferenceHit(RICE_RAW, "k1");
  const second = { ...fromReferenceHit(RICE_RAW, "k2"), grams: 80, gramsEstimated: true };
  const merged = mergeComposeItems(first, second);
  assert.equal(merged.key, "k1");
  assert.equal(merged.grams, 180);
  assert.equal(merged.gramsEstimated, true);
  assert.equal(itemTotals(merged).kcal, 657);

  // Gramsız porsiyon kalemleri: toplam ve adet toplanır.
  const portion = fromLibraryHit({ id: "f2", name: "Simit", serving_description: null, serving_grams: null, kcal: 280, protein_g: 9, carbs_g: 50, fat_g: 5 }, "p1");
  const twice = mergeComposeItems(portion, { ...portion, key: "p2" });
  assert.deepEqual(twice.fixed, { kcal: 560, protein_g: 18, carbs_g: 100, fat_g: 10 });
  assert.deepEqual(twice.fixedAmount, { quantity: 2, unit: "porsiyon" });
  assert.deepEqual(composeDuplicates([portion, { ...portion, key: "p2" }], "lunch", false)[0].mergeable, true);
});

// ---------- Son öğünler ----------

const row = (eaten_on, meal, name, kcal = 100) => ({
  name,
  grams: 100,
  unit: "g",
  quantity: null,
  kcal,
  protein_g: 1,
  carbs_g: 1,
  fat_g: 1,
  food_id: null,
  eaten_on,
  meal,
});

test("pickRecentMeals gün + öğün gruplarını en yeniden, kendi sırasıyla ve tekrarsız verir", () => {
  // Satırlar en yeniden eskiye (created_at desc).
  const rows = [
    row("2026-11-02", "breakfast", "Çay", 0),
    row("2026-11-01", "dinner", "Ayran", 76),
    row("2026-11-01", "dinner", "Pilav", 260),
    row("2026-11-01", "dinner", "Mercimek çorbası", 150),
    row("2026-11-01", "lunch", "Tost", 300),
    row("2026-10-31", "dinner", "Pilav", 250),
    row("2026-10-31", "dinner", "Mercimek Çorbası", 140),
    row("2026-10-31", "dinner", "Ayran", 70),
    row("2026-10-30", "breakfast", "Peynir", 90),
    row("2026-10-30", "breakfast", "Yumurta", 155),
  ];
  const combos = pickRecentMeals(rows, { excludeDay: "2026-11-02" });
  assert.deepEqual(
    combos.map((combo) => [combo.id, combo.foods.map((food) => food.name), combo.kcal]),
    [
      ["2026-11-01:dinner", ["Mercimek çorbası", "Pilav", "Ayran"], 486],
      // 31 Ekim akşamı aynı yiyecekler (büyük/küçük harf farkı): atlanır. Tek kalemli öğle de atlanır.
      ["2026-10-30:breakfast", ["Yumurta", "Peynir"], 245],
    ],
  );
  assert.equal(combos[0].meal, "dinner");
  assert.equal(combos[0].day, "2026-11-01");

  // Seçili gün atlanır; okuma sınırında kesilen en eski grup eksik olabilir, atılır.
  assert.deepEqual(
    pickRecentMeals(rows, { excludeDay: "2026-11-01", truncated: true }).map((combo) => combo.id),
    ["2026-10-31:dinner"],
  );
  assert.equal(pickRecentMeals(rows, { excludeDay: "x", limit: 1 }).length, 1);
});

// ---------- Taslak saklama ----------

test("parseStoredDraft geçerli taslağı geri verir, bozuk ya da eski kaydı yok sayar", () => {
  const items = [fromReferenceHit(RICE_COOKED, "k3"), fromParsedItem(parsed(), "k4")];
  const draft = {
    v: 1,
    items,
    gramsText: { k3: "150" },
    sources: { "ref:r-cooked": "k3" },
    combos: { "2026-11-01:dinner": ["k4"] },
    notes: "Not",
    rawTexts: ["öğlen lahmacun"],
    slot: "lunch",
    slotExplicit: true,
    keptApart: ["k4"],
    seq: 4,
  };
  assert.deepEqual(parseStoredDraft(JSON.stringify(draft)), draft);
  assert.equal(draftStorageKey("u1", "2026-11-02"), "lumimate:meal-draft:u1:2026-11-02");

  // Eski kayıtta olmayan alanlar varsayılana döner (portions).
  const legacy = {
    ...draft,
    items: items.map((item) => {
      const copy = { ...item };
      delete copy.portions;
      return copy;
    }),
  };
  assert.deepEqual(parseStoredDraft(JSON.stringify(legacy))?.items[0].portions, []);

  for (const bad of [
    null,
    "",
    "{",
    JSON.stringify({ ...draft, v: 2 }),
    JSON.stringify({ ...draft, items: [] }),
    JSON.stringify({ ...draft, slot: "brunch" }),
    JSON.stringify({ ...draft, items: [{ ...items[0], grams: "100" }] }),
    JSON.stringify({ ...draft, items: [{ ...items[0], per100: { kcal: "x" } }] }),
  ]) {
    assert.equal(parseStoredDraft(bad), null, String(bad).slice(0, 60));
  }
  // Bozuk yan alanlar düşer, taslak kalır.
  const messy = parseStoredDraft(JSON.stringify({ ...draft, gramsText: { k3: 1 }, combos: { a: [1] }, rawTexts: ["a", 2], seq: "x" }));
  assert.deepEqual(messy?.gramsText, {});
  assert.deepEqual(messy?.combos, {});
  assert.deepEqual(messy?.rawTexts, ["a"]);
  assert.equal(messy?.seq, 0);
});
