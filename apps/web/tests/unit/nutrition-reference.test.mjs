import assert from "node:assert/strict";
import test from "node:test";

import { getReferenceIndex } from "../../lib/nutrition-reference/dataset.ts";
import { MAX_SEARCH_QUERY_LENGTH, normalizeSearchQuery, searchFoods } from "../../lib/nutrition-reference/food-search.ts";
import {
  REFERENCE_MATCH_THRESHOLD,
  buildReferenceIndex,
  foldText,
  isAcceptedMatch,
  matchReference,
  searchReference,
  totalsFor,
} from "../../lib/nutrition-reference/search.ts";
import { groundMealItem, groundMealParseResult } from "../../lib/ai/nutrition/grounding.ts";
import { BARCODE_PATTERN, parseQuantity, toBarcodeProduct } from "../../lib/nutrition-reference/open-food-facts.ts";

// Satır biçimi: [id, en, tr, aliases, kcal, protein, carbs, fat, portions]
const ROWS = [
  ["sr173424", "Egg, whole, cooked, hard-boiled", "Yumurta, haşlanmış", ["katı yumurta"], 155, 12.6, 1.1, 10.6, [["1 large", 50]]],
  ["sr173423", "Egg, whole, cooked, fried", "Yumurta, sahanda", [], 196, 13.6, 0.8, 14.8, []],
  ["sr172185", "Eggnog", null, [], 88, 4.6, 8.1, 4.2, []],
  ["sr168877", "Rice, white, long-grain, regular, raw, enriched", "Pirinç, beyaz, çiğ", ["çiğ pirinç"], 365, 7.1, 80, 0.7, [["1 cup", 185]]],
  ["fn2708405", "Rice, white, cooked, made with butter", "Pirinç pilavı, tereyağlı", ["pilav"], 147, 2.6, 27.2, 2.6, []],
  ["sr168482", "Sweet potato, cooked, boiled, without skin", "Tatlı patates, haşlanmış", [], 76, 1.4, 17.7, 0.1, []],
  ["sr170032", "Potatoes, boiled, cooked without skin, flesh, without salt", "Patates, haşlanmış", [], 86, 1.7, 20, 0.1, []],
  ["fn2709001", "Pizza, cheese, medium crust", "Pizza, peynirli", [], 266, 11.4, 33, 9.7, []],
  ["fn2709002", "Pizza, no cheese, thin crust", null, [], 276, 7, 40, 9, []],
  ["fd2259793", "Yogurt, plain, whole milk", "Yoğurt, tam yağlı", [], 77, 3.8, 5.6, 4.5, []],
  ["fn2707000", "Yogurt, plain, whole milk", null, [], 61, 3.5, 4.7, 3.3, []],
];

const index = buildReferenceIndex(ROWS);

function mealItem(overrides = {}) {
  return {
    meal: "lunch",
    name: "Haşlanmış yumurta",
    quantity: 3,
    unit: "adet",
    grams: 150,
    kcal: 230,
    protein_g: 19,
    carbs_g: 2,
    fat_g: 16,
    confidence: 0.9,
    library_food_id: null,
    usda_query: "Egg, whole, cooked, hard-boiled",
    ...overrides,
  };
}

test("foldText Türkçe karakterleri ve büyük harfleri katlar", () => {
  assert.equal(foldText("Pirinç, ÇİĞ"), "pirinc cig");
  assert.equal(foldText("  İçli KÖFTE (ev)  "), "icli kofte ev");
  assert.equal(foldText("Şeker-Ğ ı"), "seker g i");
});

test("searchReference sözcük başıyla ve Türkçe katlamayla arar, Türkçe adı olmayanı göstermez", () => {
  assert.deepEqual(
    searchReference(index, "yum").map((food) => food.id),
    ["sr173424", "sr173423"],
  );
  assert.deepEqual(searchReference(index, "pirinc cig").map((food) => food.id), ["sr168877"]);
  assert.deepEqual(searchReference(index, "katı").map((food) => food.id), ["sr173424"]);
  assert.equal(searchReference(index, "eggnog").length, 0);
  assert.equal(searchReference(index, "   ").length, 0);
  // Adın ilk sözcüğüyle başlayan sonuç, sözcüğü sonradan geçenden önce gelir.
  assert.equal(searchReference(index, "pila")[0].id, "fn2708405");
});

test("matchReference baş sözcüğü, olumsuzlamayı ve Türkçe adı puanlar", () => {
  const egg = matchReference(index, { queryEn: "Egg, whole, cooked, hard-boiled" });
  assert.equal(egg[0].food.id, "sr173424");
  assert.ok(egg[0].score >= REFERENCE_MATCH_THRESHOLD);
  assert.equal(egg.some((match) => match.food.id === "sr172185"), false, "Eggnog baş sözcük tutmaz");

  assert.equal(matchReference(index, { queryEn: "Potatoes, boiled, cooked without skin" })[0].food.id, "sr170032");
  assert.equal(matchReference(index, { queryEn: "Pizza, cheese" })[0].food.id, "fn2709001");

  // Türkçe ad tam tutarsa İngilizce tarif zayıf olsa da o gıda öne geçer.
  assert.equal(matchReference(index, { queryEn: "Rice dish", nameTr: "pilav" })[0].food.id, "fn2708405");

  // Eşit puanda Foundation önce gelir.
  assert.equal(matchReference(index, { queryEn: "Yogurt, plain, whole milk" })[0].food.id, "fd2259793");
  assert.deepEqual(matchReference(index, { queryEn: "   " }), []);
});

test("totalsFor gramla hesaplar ve DB hassasiyetine yuvarlar", () => {
  assert.deepEqual(totalsFor({ kcal: 155, protein_g: 12.6, carbs_g: 1.1, fat_g: 10.6 }, 150), {
    kcal: 233,
    protein_g: 18.9,
    carbs_g: 1.7,
    fat_g: 15.9,
  });
});

test("groundMealItem eşleşen kalemi referanstan hesaplar, alternatifleri verir", () => {
  const grounded = groundMealItem(mealItem(), index);

  assert.equal(grounded.value_source, "reference");
  assert.deepEqual(
    { kcal: grounded.kcal, protein_g: grounded.protein_g, carbs_g: grounded.carbs_g, fat_g: grounded.fat_g },
    { kcal: 233, protein_g: 18.9, carbs_g: 1.7, fat_g: 15.9 },
  );
  assert.deepEqual(grounded.reference, {
    id: "sr173424",
    name: "Yumurta, haşlanmış",
    per100: { kcal: 155, protein_g: 12.6, carbs_g: 1.1, fat_g: 10.6 },
  });
  assert.equal(grounded.alternatives[0].id, "sr173424");
  assert.ok(grounded.alternatives.length <= 3);
  // Kullanıcının adı ve miktarı korunur.
  assert.equal(grounded.name, "Haşlanmış yumurta");
  assert.equal(grounded.grams, 150);
});

test("groundMealItem kütüphane, sorgusuz, zayıf eşleşme, gramsız ve aşırı gramlı kalemde tahmini korur", () => {
  const library = groundMealItem(mealItem({ library_food_id: "0b6f3c1e-8a4d-4f7e-9c2a-1d5e6f7a8b9c" }), index);
  assert.equal(library.value_source, "library");
  assert.equal(library.kcal, 230);

  const noQuery = groundMealItem(mealItem({ usda_query: null, name: "Mantı" }), index);
  assert.deepEqual([noQuery.value_source, noQuery.kcal, noQuery.alternatives], ["estimate", 230, []]);

  const weak = groundMealItem(mealItem({ name: "Kumpir", usda_query: "Potato, stuffed, Turkish kumpir with toppings" }), index);
  assert.equal(weak.value_source, "estimate");
  assert.equal(weak.kcal, 230);

  const noGrams = groundMealItem(mealItem({ grams: null }), index);
  assert.equal(noGrams.value_source, "estimate");
  assert.equal(noGrams.reference, null);
  assert.equal(noGrams.alternatives[0].id, "sr173424", "kullanıcı gramı girince seçebilsin");

  const tooMuch = groundMealItem(mealItem({ grams: 5000, usda_query: "Rice, white, long-grain, regular, raw" }), index);
  assert.equal(tooMuch.value_source, "estimate");
});

test("groundMealItem yalnız kısmi Türkçe adla kabul etmez, Türkçe adlı eşdeğeri İngilizce ada tercih eder", () => {
  const rows = [
    ["fn1", "Meatballs, meatless", "Köfte, vejetaryen", [], 197, 15, 8, 11, []],
    ["fn2", "Bread, white", null, [], 267, 9, 49, 3.6, []],
    ["sr2", "Bread, white, commercially prepared", "Ekmek, beyaz", [], 270, 9, 49, 3.3, []],
  ];
  const local = buildReferenceIndex(rows);

  // "köfte" Türkçe adda geçiyor ama İngilizce tarifin yarısı tutmuyor ve gıda "meatless": tahmin kalır.
  const kofte = groundMealItem(mealItem({ name: "Köfte", usda_query: "Meatballs, beef", grams: 150 }), local);
  assert.equal(kofte.value_source, "estimate");

  const bread = groundMealItem(mealItem({ name: "Ekmek", usda_query: "Bread, white", grams: 50 }), local);
  assert.equal(bread.value_source, "reference");
  assert.equal(bread.reference.name, "Ekmek, beyaz");
  assert.ok(bread.alternatives.every((option) => option.name !== "Bread, white"), "İngilizce ad seçeneklerde görünmez");
});

test("searchReference temel gıdayı ('Pirinç, …') bileşik addan ('Pirinç cipsi') önce gösterir", () => {
  const local = buildReferenceIndex([
    ["a", "Rice crackers", "Pirinç cipsi", [], 384, 8, 81, 3, []],
    ["b", "Rice, white, raw", "Pirinç, beyaz, çiğ", [], 365, 7, 80, 0.7, []],
  ]);
  assert.deepEqual(searchReference(local, "pirinç").map((food) => food.id), ["b", "a"]);
});

test("groundMealParseResult notları korur", () => {
  const result = groundMealParseResult({ items: [mealItem()], notes: "Porsiyon varsayıldı." }, index);
  assert.equal(result.notes, "Porsiyon varsayıldı.");
  assert.equal(result.items[0].value_source, "reference");
});

test("searchFoods kütüphaneyi Türkçe katlamayla süzer ve referans sonuçlarını 100 g değerleriyle döner", () => {
  const library = [
    { id: "f1", name: "Haşlanmış yumurta", aliases: ["lop"], serving_description: "2 adet", serving_grams: "100", kcal: 155, protein_g: "12.6", carbs_g: null, fat_g: 10.6 },
    { id: "f2", name: "Mercimek çorbası", aliases: null, serving_description: "1 kase", serving_grams: null, kcal: "150", protein_g: 9, carbs_g: 20, fat_g: 4 },
  ];

  const result = searchFoods("hasla yum", library, index);
  assert.deepEqual(result.library, [
    { id: "f1", name: "Haşlanmış yumurta", serving_description: "2 adet", serving_grams: 100, kcal: 155, protein_g: 12.6, carbs_g: 0, fat_g: 10.6 },
  ]);
  assert.deepEqual(searchFoods("lop", library, index).library.map((hit) => hit.id), ["f1"]);
  assert.deepEqual(searchFoods("yum", library, index).reference[0], {
    id: "sr173424",
    name: "Yumurta, haşlanmış",
    per100: { kcal: 155, protein_g: 12.6, carbs_g: 1.1, fat_g: 10.6 },
    portions: [{ label: "1 large", grams: 50 }],
  });
});

test("normalizeSearchQuery boş, sembol ve uzun sorguyu reddeder", () => {
  assert.equal(normalizeSearchQuery("  yumurta   haşlanmış "), "yumurta haşlanmış");
  assert.equal(normalizeSearchQuery(null), null);
  assert.equal(normalizeSearchQuery("   "), null);
  assert.equal(normalizeSearchQuery("%%%"), null);
  assert.equal(normalizeSearchQuery("a".repeat(MAX_SEARCH_QUERY_LENGTH + 1)), null);
});

test("gerçek referans verisi yüklenir ve temel gıdalar doğru değerle eşleşir", () => {
  const real = getReferenceIndex();
  assert.ok(real.foods.length > 10000);

  for (const [query, id, kcal] of [
    ["Egg, whole, cooked, hard-boiled", "sr173424", 155],
    ["Rice, white, cooked, made with butter", "fn2708405", 147],
    ["Soup, lentil", "fn2707462", 60],
  ]) {
    const [best] = matchReference(real, { queryEn: query });
    assert.equal(best.food.id, id, query);
    assert.equal(best.food.kcal, kcal, query);
  }

  // Türkçe adlar: temel gıdalar aramada ilk sırada; suyla pişen gıdada pişmiş hâli önce (nutrition-meal-add.test.mjs).
  assert.equal(searchReference(real, "pirinç")[0].tr, "Pirinç, beyaz, haşlanmış");
  assert.equal(searchReference(real, "mercimek çorbası")[0].tr, "Mercimek çorbası");
  assert.equal(searchReference(real, "haşlanmış yumurta")[0].tr, "Yumurta, haşlanmış");
  assert.ok(real.foods.filter((entry) => entry.food.tr).length > 2500);
});

// Gerçek Claude çıktılarından (2026-10-29 canlı deneme) alınan sorgular.
test("matchReference 'without X'i Türkçe ada üstün tutar, 'with X'i yalnız X varsa sayar", () => {
  const real = getReferenceIndex();
  const best = (queryEn, nameTr) => matchReference(real, { queryEn, nameTr }, 1)[0];

  // Yağ ayrı kalem yazılmışken yağlı çoban salata seçilmez (iki kez sayılırdı); soslu istenince seçilir.
  assert.equal(isAcceptedMatch(best("Salad, tomato and cucumber, without dressing", "Çoban salata")), false);
  const dressed = best("Salad, tomato and cucumber, with oil and vinegar", "Çoban salata");
  assert.equal(dressed.food.tr, "Çoban salata");
  assert.ok(isAcceptedMatch(dressed));

  // "with tomatoes and peppers": yalnız yumurta olan gıda menemen yerine kabul edilmez.
  const menemen = best("Egg, whole, scrambled, with tomatoes and peppers", "Menemen (2 yumurtalı)");
  assert.ok(!isAcceptedMatch(menemen) || menemen.food.tr?.startsWith("Menemen"), menemen.food.en);

  // "with milk" sütlü gıdada eşleşir; "made with oil" tereyağlı değil sıvı yağlı pilavı, yumurtalı makarnayı değil düzü öne alır.
  assert.equal(best("Oatmeal, cooked with milk", "Yulaf lapası").food.tr, "Yulaf lapası, sütle, yağlı");
  assert.ok(isAcceptedMatch(best("Oatmeal, cooked with milk", "Yulaf lapası")));
  assert.equal(best("Rice, white, cooked, made with oil", "Pilav").food.tr, "Pirinç pilavı, sıvı yağlı");
  assert.equal(best("Pasta, cooked, made with oil", "Makarna").food.tr, "Makarna, haşlanmış");

  // Seçenekler yalnız Türkçe adlı gıdalardır ("Empanada, chicken, with vegetables" gibi adaylar gösterilmez).
  const sote = groundMealItem(mealItem({ name: "Tavuk sote", usda_query: "Chicken, stewed with vegetables", grams: 200 }), real);
  assert.ok(sote.alternatives.length > 0);
  assert.ok(sote.alternatives.every((option) => real.foods.some((entry) => entry.food.id === option.id && entry.food.tr)));
});

// Sunucu denetiminin (2026-10-30) bulduğu yanlış eşleşmeler: belirleyici nitelik ezilmesin, yanlış referans "tahmini"
// işaretsiz gelmesin.
test("groundMealItem belirleyici niteliği korur ve AI tahmininden aşırı sapan referansı uygulamaz", () => {
  const real = getReferenceIndex();
  const ground = (name, usda_query, grams, kcal) => groundMealItem(mealItem({ name, usda_query, grams, kcal, quantity: 1, unit: "porsiyon" }), real);

  // Şekersiz kola şekerli kolaya bağlanmaz (kalori 2 katından fazla sapıyor): tahmin kalır, seçenek olarak durur.
  const zero = ground("Kola", "Beverages, carbonated, cola, sugar-free", 330, 2);
  assert.equal(zero.value_source, "estimate");
  assert.equal(zero.kcal, 2);
  assert.ok(zero.alternatives.length > 0);

  // "nonfat" ↔ "fat free / skim" eşdeğerdir: yağsız süt koyun sütüne değil yağsız inek sütüne bağlanır.
  const skim = ground("Süt", "Milk, nonfat, fluid", 200, 70);
  assert.equal(skim.value_source, "reference");
  assert.equal(skim.reference.name, "Süt, inek, yağsız");

  // "without added fat" tereyağlı pilavı dışlar; "with sausage" sucuksuz yumurtaya bağlanmaz; Türkçe ad tutsa da kapsama
  // düşükse ("Balık" ↔ "Fish, NFS") kabul edilmez.
  assert.notEqual(ground("Pilav", "Rice, white, cooked, without added fat", 150, 195).reference?.name, "Pirinç pilavı, tereyağlı");
  assert.equal(ground("Sucuklu yumurta", "Egg, whole, fried, with sausage", 150, 330).value_source, "estimate");
  assert.equal(ground("Balık", "Fish, mackerel, cooked", 150, 390).value_source, "estimate");
});

test("toBarcodeProduct OFF ürününü 100 g/ml değerleri ve paket miktarıyla çözer", () => {
  const product = toBarcodeProduct("8690000000001", {
    product_name: "Ayran",
    product_name_tr: "  Ayran  ",
    brands: "Örnek, Başka",
    quantity: "300 ml",
    nutrition_data_per: "100ml",
    nutriments: { "energy-kcal_100g": 35.4, proteins_100g: "1.7", carbohydrates_100g: 2.6, fat_100g: 1.8 },
  });
  assert.deepEqual(product, {
    barcode: "8690000000001",
    name: "Ayran",
    brand: "Örnek",
    unit: "ml",
    per100: { kcal: 35, protein_g: 1.7, carbs_g: 2.6, fat_g: 1.8 },
    packageAmount: 300,
    servingAmount: null,
    libraryFoodId: null,
  });

  // kcal yoksa kJ'den çevrilir; product_quantity önceliklidir.
  const fromKj = toBarcodeProduct("12345678", {
    product_name: "Bisküvi",
    product_quantity: "150",
    product_quantity_unit: "g",
    serving_quantity: 25,
    nutriments: { "energy-kj_100g": 2000, proteins_100g: 7, carbohydrates_100g: 70, fat_100g: 18 },
  });
  assert.equal(fromKj.per100.kcal, 478);
  assert.equal(fromKj.unit, "g");
  assert.equal(fromKj.packageAmount, 150);
  assert.equal(fromKj.servingAmount, 25);

  // Yarım gramdan küçük porsiyon (tek draje) 0'a yuvarlanıp kaydı bozmaz; yok sayılır.
  const tiny = toBarcodeProduct("12345678", {
    product_name: "Draje",
    quantity: "18 g",
    serving_quantity: "0.49",
    nutriments: { "energy-kcal_100g": 390, carbohydrates_100g: 97 },
  });
  assert.equal(tiny.servingAmount, null);
  assert.equal(tiny.packageAmount, 18);

  assert.equal(toBarcodeProduct("12345678", { product_name: "X", nutriments: {} }), null, "kalori yok");
  assert.equal(toBarcodeProduct("12345678", { nutriments: { "energy-kcal_100g": 100 } }), null, "ad yok");
  assert.equal(toBarcodeProduct("12345678", { product_name: "X", nutriments: { "energy-kcal_100g": 5000 } }), null, "gerçek dışı");
  assert.equal(toBarcodeProduct("12345678", null), null);

  // Kalori makrolarla tutarsızsa (kcal 0 girilmiş) eksik sayılır; yanlış değer kütüphanede kalıcılaşmasın.
  assert.equal(
    toBarcodeProduct("12345678", { product_name: "Bisküvi", nutriments: { "energy-kcal_100g": 0, proteins_100g: 6, carbohydrates_100g: 60, fat_100g: 28 } }),
    null,
  );
  // Şekersiz içecek (kalori ve makro sıfır) geçerlidir.
  assert.equal(toBarcodeProduct("12345678", { product_name: "Kola zero", nutriments: { "energy-kcal_100g": 0.3, carbohydrates_100g: 0 } }).per100.kcal, 0);
});

test("parseQuantity litre, kilogram ve santilitreyi gram/ml'ye çevirir", () => {
  assert.deepEqual(parseQuantity("1 L"), { amount: 1000, unit: "ml" });
  assert.deepEqual(parseQuantity("0,5 kg"), { amount: 500, unit: "g" });
  assert.deepEqual(parseQuantity("33 cl"), { amount: 330, unit: "ml" });
  assert.deepEqual(parseQuantity("200g"), { amount: 200, unit: "g" });
  assert.equal(parseQuantity("6 adet"), null);
  assert.equal(parseQuantity(null), null);
  assert.ok(BARCODE_PATTERN.test("8690000000001"));
  assert.equal(BARCODE_PATTERN.test("12ab5678"), false);
});
