import assert from "node:assert/strict";
import test from "node:test";

import {
  barcodeLibraryFood,
  composeMeals,
  composeTotals,
  countLabel,
  fromBarcodeProduct,
  fromLabel,
  fromLibraryHit,
  fromParsedItem,
  fromRecentFood,
  fromReferenceHit,
  homeSuggestionsView,
  itemTotals,
  looksLikeMealSentence,
  parseGrams,
  pickRecentFoods,
  toComposeEntries,
  toComposeEntryInput,
  validateCompose,
  withAlternative,
} from "../../lib/features/nutrition/meal-compose.ts";

const EGG = { id: "sr173424", name: "Yumurta, haşlanmış", per100: { kcal: 155, protein_g: 12.6, carbs_g: 1.1, fat_g: 10.6 } };
const RICE_RAW = { id: "sr168877", name: "Pirinç, beyaz, çiğ", per100: { kcal: 365, protein_g: 7.1, carbs_g: 80, fat_g: 0.7 } };
const RICE_COOKED = { id: "fn2708403", name: "Pirinç, pişmiş", per100: { kcal: 129, protein_g: 2.7, carbs_g: 28, fat_g: 0.3 } };

function grounded(overrides = {}) {
  return {
    meal: "lunch",
    name: "Haşlanmış yumurta",
    quantity: 3,
    unit: "adet",
    grams: 150,
    kcal: 233,
    protein_g: 18.9,
    carbs_g: 1.7,
    fat_g: 15.9,
    confidence: 0.9,
    library_food_id: null,
    usda_query: "Egg, whole, cooked, hard-boiled",
    value_source: "reference",
    reference: EGG,
    alternatives: [EGG],
    ...overrides,
  };
}

test("fromParsedItem referans kalemini 100 g değeri ve adet etiketiyle taslağa çevirir", () => {
  const item = fromParsedItem(grounded(), "k1", "3 haşlanmış yumurta");

  assert.deepEqual(item.per100, EGG.per100);
  assert.equal(item.estimated, false);
  assert.equal(item.source, "ai");
  assert.equal(countLabel(item), "3 adet");
  assert.deepEqual(itemTotals(item), { kcal: 233, protein_g: 18.9, carbs_g: 1.7, fat_g: 15.9 });
  assert.equal(countLabel({ ...item, grams: 120 }), "", "tam kat değilse etiket yok");
  assert.equal(countLabel({ ...item, grams: 200 }), "4 adet");

  // Adet başı gram tam bölünmese de (100 g / 3 adet = 33,33 g) adet korunur ve adetle yazılır.
  const third = fromParsedItem(grounded({ quantity: 3, grams: 100 }), "k2");
  assert.equal(countLabel(third), "3 adet");
  assert.equal(countLabel({ ...third, grams: 200 }), "6 adet");
  assert.equal(countLabel({ ...third, grams: 67 }), "");
  const entry = toComposeEntryInput(third, "lunch");
  assert.equal(entry.quantity, 3);
  assert.equal(entry.unit, "adet");
  assert.equal(countLabel(fromParsedItem(grounded({ quantity: 7, grams: 200 }), "k3")), "7 adet");
});

test("fromParsedItem tahmin kaleminde 100 g değerini toplamdan türetir, gramsızda sabit toplam kullanır", () => {
  const estimate = fromParsedItem(
    grounded({ name: "Mantı", value_source: "estimate", reference: null, alternatives: [], quantity: 1, unit: "porsiyon", grams: 250, kcal: 500, protein_g: 20, carbs_g: 60, fat_g: 18 }),
    "k2",
  );
  assert.equal(estimate.estimated, true);
  assert.deepEqual(estimate.per100, { kcal: 200, protein_g: 8, carbs_g: 24, fat_g: 7.2 });
  assert.deepEqual(itemTotals({ ...estimate, grams: 125 }), { kcal: 250, protein_g: 10, carbs_g: 30, fat_g: 9 });

  const noGrams = fromParsedItem(grounded({ value_source: "estimate", reference: null, grams: null }), "k3");
  assert.equal(noGrams.per100, null);
  assert.deepEqual(itemTotals(noGrams), { kcal: 233, protein_g: 18.9, carbs_g: 1.7, fat_g: 15.9 });
  // Gramsız kalemin söylenen miktarı ("3 adet") etikete ve kayda geçer.
  assert.equal(countLabel(noGrams), "3 adet");
  const entry = toComposeEntryInput(noGrams, "lunch");
  assert.deepEqual([entry.quantity, entry.unit, entry.grams], [3, "adet", null]);

  const drink = fromParsedItem(grounded({ name: "Ayran", unit: "ml", quantity: 300, grams: 300 }), "k4");
  assert.equal(drink.unit, "ml");
  assert.equal(drink.each, null);
});

test("fromReferenceHit 100 g, fromLibraryHit porsiyon gramıyla başlar", () => {
  const reference = fromReferenceHit({ ...RICE_RAW, portions: [] }, "r1");
  assert.equal(reference.grams, 100);
  assert.equal(reference.source, "manual");
  assert.equal(itemTotals(reference).kcal, 365);

  const soup = { id: "f1", name: "Mercimek çorbası", serving_description: "1 kase", serving_grams: 250, kcal: 150, protein_g: 9, carbs_g: 20, fat_g: 4 };
  const library = fromLibraryHit(soup, "l1");
  assert.equal(library.libraryFoodId, "f1");
  assert.equal(library.source, "library");
  assert.deepEqual(itemTotals({ ...library, grams: 500 }), { kcal: 300, protein_g: 18, carbs_g: 40, fat_g: 8 });

  const servingOnly = fromLibraryHit({ ...soup, id: "f2", serving_grams: null }, "l2");
  assert.equal(servingOnly.grams, null);
  assert.equal(itemTotals(servingOnly).kcal, 150);

  // Barkodla hatırlanan içecek ml birimiyle gelir.
  const cola = fromLibraryHit({ ...soup, id: "f3", name: "Kola", serving_description: "330 ml", serving_grams: 330, kcal: 139 }, "l3");
  assert.equal(cola.unit, "ml");
});

test("withAlternative eşleşmeyi, adı ve değerleri değiştirir", () => {
  const item = fromParsedItem(grounded({ name: "Pirinç", quantity: 100, unit: "g", grams: 100, reference: RICE_RAW, alternatives: [RICE_RAW, RICE_COOKED] }), "k5");
  assert.equal(item.referenceId, RICE_RAW.id, "seçili eşleşme kimlikle işaretlenir");
  const cooked = withAlternative({ ...item, estimated: true, gramsEstimated: true }, RICE_COOKED);

  assert.equal(cooked.name, "Pirinç, pişmiş");
  assert.equal(cooked.estimated, false);
  assert.equal(cooked.gramsEstimated, true, "fotoğraftan tahmin edilen gram eşleşme değişse de tahmini kalır");
  assert.equal(cooked.referenceId, RICE_COOKED.id);
  assert.equal(itemTotals(cooked).kcal, 129);
});

test("toComposeEntries öğün elle seçilmediyse kalem öğününü korur, seçildiyse hepsini o öğüne yazar", () => {
  const egg = fromParsedItem(grounded({ meal: "breakfast" }), "k1");
  const lahmacun = fromParsedItem(grounded({ meal: "lunch", name: "Lahmacun", value_source: "estimate", reference: null, alternatives: [] }), "k2");
  const searched = fromReferenceHit({ ...RICE_RAW, portions: [] }, "k3");

  assert.deepEqual(toComposeEntries([egg, lahmacun, searched], "dinner", false).map((entry) => entry.meal), ["breakfast", "lunch", "dinner"]);
  assert.deepEqual(composeMeals([egg, lahmacun, searched], "dinner", false), ["breakfast", "lunch", "dinner"]);
  assert.deepEqual(toComposeEntries([egg, lahmacun], "dinner", true).map((entry) => entry.meal), ["dinner", "dinner"]);
  assert.deepEqual(composeMeals([egg], "lunch", false), ["breakfast"]);
});

test("composeTotals kalemleri toplar, parseGrams sınırları uygular", () => {
  const egg = fromParsedItem(grounded(), "k1");
  const rice = fromReferenceHit({ ...RICE_RAW, portions: [] }, "r1");
  assert.deepEqual(composeTotals([egg, rice]), { kcal: 598, protein_g: 26, carbs_g: 81.7, fat_g: 16.6 });

  assert.equal(parseGrams(" 150 "), 150);
  assert.equal(parseGrams("12,6"), 13);
  assert.equal(parseGrams(""), null);
  assert.equal(parseGrams("0"), null);
  assert.equal(parseGrams("5001"), null);
  assert.equal(parseGrams("1.2.3"), null);
});

test("validateCompose miktarı eksik ya da DB sınırını aşan kalemi bulur", () => {
  const egg = fromParsedItem(grounded(), "k1");
  assert.deepEqual(validateCompose([egg]), { ok: true });
  assert.deepEqual(validateCompose([{ ...egg, grams: null }]), { ok: false, key: "k1", error: "Haşlanmış yumurta için miktar yaz." });
  const many = Array.from({ length: 31 }, (_, index) => ({ ...egg, key: `m${index}` }));
  assert.deepEqual(validateCompose(many), { ok: false, key: "m30", error: "Bir seferde en fazla 30 kalem eklenir; fazlasını çıkar." });
  assert.equal(validateCompose([{ ...egg, grams: 0 }]).ok, false, "0 g DB'de reddedilir");

  const oil = { ...fromReferenceHit({ id: "x", name: "Zeytinyağı", per100: { kcal: 884, protein_g: 0, carbs_g: 0, fat_g: 100 }, portions: [] }, "o1"), grams: 2000 };
  assert.equal(validateCompose([oil]).ok, false);
});

test("toComposeEntryInput adetli kalemi adetle, diğerini gramla yazar", () => {
  const egg = fromParsedItem(grounded(), "k1");
  assert.deepEqual(toComposeEntryInput(egg, "breakfast"), {
    meal: "breakfast",
    name: "Haşlanmış yumurta",
    quantity: 3,
    unit: "adet",
    grams: 150,
    kcal: 233,
    protein_g: 18.9,
    carbs_g: 1.7,
    fat_g: 15.9,
    food_id: null,
    source: "ai",
  });

  const rice = { ...fromReferenceHit({ ...RICE_RAW, portions: [] }, "r1"), grams: 80 };
  assert.deepEqual(toComposeEntryInput(rice, "lunch"), {
    meal: "lunch",
    name: "Pirinç, beyaz, çiğ",
    quantity: 80,
    unit: "g",
    grams: 80,
    kcal: 292,
    protein_g: 5.7,
    carbs_g: 64,
    fat_g: 0.6,
    food_id: null,
    source: "manual",
  });
});

test("fromBarcodeProduct paket miktarıyla, kütüphanedeki üründe barkodsuz başlar", () => {
  const product = {
    barcode: "8690000000001",
    name: "Ayran",
    brand: null,
    unit: "ml",
    per100: { kcal: 35, protein_g: 1.7, carbs_g: 2.6, fat_g: 1.8 },
    packageAmount: 300,
    servingAmount: null,
    libraryFoodId: null,
  };
  const item = fromBarcodeProduct(product, "b1");
  assert.equal(item.grams, 300);
  assert.equal(item.unit, "ml");
  assert.equal(item.source, "barcode");
  assert.equal(item.barcode, "8690000000001");
  assert.equal(countLabel(item), "1 paket");
  assert.equal(itemTotals(item).kcal, 105);

  const known = fromBarcodeProduct({ ...product, libraryFoodId: "f1", packageAmount: null, servingAmount: null }, "b2");
  assert.equal(known.grams, 100);
  assert.equal(known.barcode, null, "kütüphanede zaten var, yeniden kaydedilmez");
  assert.equal(known.libraryFoodId, "f1");

  // Büyük pakette (400 g kavanoz) porsiyon, porsiyon da yoksa 100 g; paketin tamamı varsayılan olmaz.
  const jar = { ...product, unit: "g", packageAmount: 400 };
  assert.equal(fromBarcodeProduct({ ...jar, servingAmount: 15 }, "b3").grams, 15);
  assert.equal(countLabel(fromBarcodeProduct({ ...jar, servingAmount: 15 }, "b4")), "1 porsiyon");
  assert.equal(fromBarcodeProduct(jar, "b5").grams, 100);
});

const LABEL = {
  product_name: "Kakaolu yulaf bar",
  serving_grams: 40,
  per_100_unit: "g",
  per_100: { kcal: 412, protein_g: 9.5, carbs_g: 58.3, fat_g: 14.8 },
  per_serving: { kcal: 165, protein_g: 3.8, carbs_g: 23.3, fat_g: 5.9 },
  notes: null,
};

test("barcodeLibraryFood ürünü ilk okutmadaki porsiyonla hatırlar (ikinci okutma aynı miktarla gelir)", () => {
  const can = fromBarcodeProduct(
    { barcode: "5449000000996", name: "Kola", brand: null, unit: "ml", per100: { kcal: 42, protein_g: 0, carbs_g: 10.6, fat_g: 0 }, packageAmount: 330, servingAmount: null, libraryFoodId: null },
    "b1",
  );
  assert.deepEqual(barcodeLibraryFood(can), {
    barcode: "5449000000996",
    name: "Kola",
    servingDescription: "330 ml",
    servingGrams: 330,
    perServing: { kcal: 139, protein_g: 0, carbs_g: 35, fat_g: 0 },
    source: "open_food_facts",
  });

  // Porsiyonu bilinmeyen büyük paket 100 g ile; etiketten okunan ürün etiketin porsiyonuyla ve label_photo kaynağıyla.
  const jar = fromBarcodeProduct({ barcode: "3017620422003", name: "Nutella", unit: "g", per100: { kcal: 539, protein_g: 6.3, carbs_g: 57.5, fat_g: 30.9 }, packageAmount: 400, servingAmount: null, libraryFoodId: null, brand: null }, "b2");
  assert.equal(barcodeLibraryFood(jar).servingGrams, 100);
  assert.equal(barcodeLibraryFood({ ...jar, barcode: null }), null, "kütüphanede zaten olan ürün yeniden yazılmaz");
  const label = fromLabel(LABEL, "l9", "Yulaf bar", "8690000000009");
  assert.equal(countLabel(label), "1 porsiyon");
  assert.deepEqual([barcodeLibraryFood(label).servingGrams, barcodeLibraryFood(label).source], [40, "label_photo"]);
});

test("fromLabel 100 g değerini tercih eder, yalnız porsiyon varsa 100 g'a çevirir, kalori yoksa null döner", () => {
  const item = fromLabel(LABEL, "l1", "  Yulaf bar  ");
  assert.equal(item.name, "Yulaf bar");
  assert.equal(item.grams, 40);
  assert.deepEqual(item.per100, LABEL.per_100);
  assert.equal(itemTotals(item).kcal, 165);
  assert.equal(item.barcode, null);
  assert.equal(fromLabel(LABEL, "l0", "", "8690000000002").barcode, "8690000000002", "bulunamayan barkod etikete taşınır");

  const servingOnly = { ...LABEL, per_100_unit: null, per_100: { kcal: null, protein_g: null, carbs_g: null, fat_g: null } };
  const derived = fromLabel(servingOnly, "l2", "");
  assert.equal(derived.name, "Kakaolu yulaf bar");
  assert.equal(derived.per100.kcal, 412.5);

  const servingNoGrams = fromLabel({ ...servingOnly, serving_grams: null, product_name: null }, "l3", "");
  assert.equal(servingNoGrams.name, "Paketli ürün");
  assert.equal(servingNoGrams.grams, null);
  assert.equal(itemTotals(servingNoGrams).kcal, 165);

  assert.equal(fromLabel({ ...servingOnly, per_serving: { kcal: null, protein_g: 1, carbs_g: null, fat_g: null } }, "l4", ""), null);
});

test("pickRecentFoods aynı adlıları atar, fromRecentFood miktarı ve adedi korur", () => {
  const rows = [
    { name: "Haşlanmış yumurta", grams: 100, unit: "adet", quantity: 2, kcal: 155, protein_g: 12.6, carbs_g: 1.1, fat_g: 10.6, food_id: null },
    { name: "haşlanmış YUMURTA", grams: 50, unit: "adet", quantity: 1, kcal: 78, protein_g: 6.3, carbs_g: 0.6, fat_g: 5.3, food_id: null },
    { name: "Mercimek çorbası", grams: null, unit: "kase", quantity: 1, kcal: 150, protein_g: 9, carbs_g: 20, fat_g: 4, food_id: "f1" },
  ];
  const picked = pickRecentFoods(rows, 8);
  assert.deepEqual(picked.map((row) => row.name), ["Haşlanmış yumurta", "Mercimek çorbası"]);

  const egg = fromRecentFood(picked[0], "r1");
  assert.equal(countLabel(egg), "2 adet");
  assert.equal(itemTotals({ ...egg, grams: 150 }).kcal, 233);
  const soup = fromRecentFood(picked[1], "r2");
  assert.equal(soup.source, "library");
  assert.equal(itemTotals(soup).kcal, 150);
});

test("looksLikeMealSentence cümleyi tek sözcükten ayırır", () => {
  for (const text of ["3 haşlanmış yumurta", "yumurta, peynir", "yumurta ve peynir", "bir kase mercimek çorbası içtim", "100 g pirinç"]) {
    assert.equal(looksLikeMealSentence(text), true, text);
  }
  for (const text of ["yumurta", "beyaz peynir", "mercimek çorbası", "  ", ""]) {
    assert.equal(looksLikeMealSentence(text), false, text);
  }
});

test("homeSuggestionsView: \"Kayıtlı\" kartıyla açılan panelde korunmuş taslak kayıtlı öğünleri gizlemez", () => {
  // Taslak boş: örnek, son yenenler ve kayıtlı öğünler; ayrıştırma sürerken öneri yok.
  assert.equal(homeSuggestionsView(0, false, false), "all");
  assert.equal(homeSuggestionsView(0, false, true), "all");
  assert.equal(homeSuggestionsView(0, true, true), null);
  // Taslak dolu: düz açılışta taslak ekranı kaplar; "Kayıtlı" ile açılışta kayıtlı öğünler taslağın altında kalır.
  assert.equal(homeSuggestionsView(2, false, false), null);
  assert.equal(homeSuggestionsView(2, false, true), "saved");
  assert.equal(homeSuggestionsView(2, true, true), "saved");
});
