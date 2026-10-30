// USDA FoodData Central CSV'lerinden sunucu tarafı besin referansını üretir:
// apps/web/lib/nutrition-reference/foods.json (100 g başına kcal ve makrolar, porsiyonlar, Türkçe adlar).
//
// Kullanım: node scripts/food-reference/build.mjs <sr_legacy_dir> <foundation_dir> <fndds_dir>
// Dizinler fdc.nal.usda.gov/download-datasets adresindeki CSV zip'lerinin açılmış halidir:
//   FoodData_Central_sr_legacy_food_csv_2018-04, FoodData_Central_foundation_food_csv_2026-04-30,
//   FoodData_Central_survey_food_csv_2024-10-31.
// Türkçe adlar ve takma adlar scripts/food-reference/tr-names.json'dan gelir (elle derlenir, kaynak dosya).

import { createReadStream } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";

const [srDir, foundationDir, fnddsDir] = process.argv.slice(2);

if (!srDir || !foundationDir || !fnddsDir) {
  console.error("Kullanım: node scripts/food-reference/build.mjs <sr_legacy_dir> <foundation_dir> <fndds_dir>");
  process.exit(1);
}

const OUTPUT = resolve("apps/web/lib/nutrition-reference/foods.json");
const TR_NAMES = resolve("scripts/food-reference/tr-names.json");

// Enerji: SR 1008 verir; Foundation çoğunlukla yalnız Atwater değerlerini (2048 özgül, 2047 genel) verir.
// Karbonhidrat: 1005 (farkla); Foundation'da yoksa 1050 (toplamla).
// FNDDS food_nutrient.nutrient_id sütununda eski besin numaralarını kullanır: 208 enerji, 203 protein, 204 yağ, 205 karbonhidrat.
const NUTRIENTS = {
  kcal: ["1008", "2048", "2047", "208"],
  protein: ["1003", "203"],
  fat: ["1004", "204"],
  carbs: ["1005", "1050", "205"],
};
const WANTED = new Set(Object.values(NUTRIENTS).flat());

const SR_EXCLUDED_CATEGORIES = new Set([
  "Baby Foods",
  "Fast Foods",
  "Restaurant Foods",
  "American Indian/Alaska Native Foods",
]);
// FNDDS: bebek maması/formül ve anne sütü kategorileri (WWEIA 9xxx, protein tozları hariç).
const isExcludedWweia = (code) => /^9[0-6]/.test(code);
const MAX_PORTIONS = 4;

function parseCsvLine(line) {
  const fields = [];
  let field = "";
  let quoted = false;

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];

    if (quoted) {
      if (char === '"' && line[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      fields.push(field);
      field = "";
    } else {
      field += char;
    }
  }

  fields.push(field);
  return fields;
}

async function readCsv(path, onRow) {
  const lines = createInterface({ input: createReadStream(path, "utf8"), crlfDelay: Infinity });
  let header = null;

  for await (const line of lines) {
    if (!line) continue;
    const fields = parseCsvLine(line);

    if (!header) {
      header = fields.map((name) => name.replace(/^﻿/, ""));
      continue;
    }

    onRow(Object.fromEntries(header.map((name, index) => [name, fields[index] ?? ""])));
  }
}

async function readRows(path) {
  const rows = [];
  await readCsv(path, (row) => rows.push(row));
  return rows;
}

const round1 = (value) => Math.round(value * 10) / 10;

async function loadDataset({ prefix, dir, keepFood, portionLabel }) {
  const foods = new Map();

  await readCsv(join(dir, "food.csv"), (row) => {
    if (keepFood(row)) foods.set(row.fdc_id, { id: `${prefix}${row.fdc_id}`, en: row.description.trim(), values: {} });
  });

  await readCsv(join(dir, "food_nutrient.csv"), (row) => {
    const food = foods.get(row.fdc_id);
    if (!food || !WANTED.has(row.nutrient_id)) return;
    const amount = Number(row.amount);
    if (Number.isFinite(amount)) food.values[row.nutrient_id] = amount;
  });

  const portions = new Map();
  await readCsv(join(dir, "food_portion.csv"), (row) => {
    if (!foods.has(row.fdc_id)) return;
    const grams = Number(row.gram_weight);
    const label = portionLabel(row);
    if (!label || !Number.isFinite(grams) || grams <= 0) return;
    const list = portions.get(row.fdc_id) ?? [];
    list.push({ seq: Number(row.seq_num) || list.length + 1, label, grams: round1(grams) });
    portions.set(row.fdc_id, list);
  });

  const rows = [];

  for (const [fdcId, food] of foods) {
    const pick = (ids) => ids.map((id) => food.values[id]).find((value) => value !== undefined);
    const kcal = pick(NUTRIENTS.kcal);
    if (kcal === undefined) continue;

    const seen = new Set();
    const foodPortions = (portions.get(fdcId) ?? [])
      .sort((a, b) => a.seq - b.seq)
      .filter((portion) => !seen.has(portion.label) && seen.add(portion.label))
      .slice(0, MAX_PORTIONS)
      .map((portion) => [portion.label, portion.grams]);

    rows.push({
      id: food.id,
      en: food.en,
      kcal: Math.round(kcal),
      protein: round1(pick(NUTRIENTS.protein) ?? 0),
      carbs: round1(Math.max(0, pick(NUTRIENTS.carbs) ?? 0)),
      fat: round1(pick(NUTRIENTS.fat) ?? 0),
      portions: foodPortions,
    });
  }

  return rows;
}

const clean = (text) => text.replace(/\s+/g, " ").trim();

const srCategories = new Map(
  (await readRows(join(srDir, "food_category.csv"))).map((row) => [row.id, row.description]),
);
const sr = await loadDataset({
  prefix: "sr",
  dir: srDir,
  keepFood: (row) => !SR_EXCLUDED_CATEGORIES.has(srCategories.get(row.food_category_id)),
  portionLabel: (row) => clean(`${row.amount} ${row.modifier}`),
});

const units = new Map(
  (await readRows(join(foundationDir, "measure_unit.csv"))).map((row) => [row.id, row.name]),
);
const foundation = await loadDataset({
  prefix: "fd",
  dir: foundationDir,
  keepFood: (row) => row.data_type === "foundation_food",
  portionLabel: (row) => {
    const unit = units.get(row.measure_unit_id);
    return clean(`${Number(row.amount) || 1} ${unit && unit !== "undetermined" ? unit : ""} ${row.modifier}`);
  },
});

const fnddsCategories = new Map(
  (await readRows(join(fnddsDir, "survey_fndds_food.csv"))).map((row) => [row.fdc_id, row.wweia_category_number]),
);
const fndds = await loadDataset({
  prefix: "fn",
  dir: fnddsDir,
  keepFood: (row) => !isExcludedWweia(fnddsCategories.get(row.fdc_id) ?? ""),
  portionLabel: (row) => (/quantity not specified/i.test(row.portion_description) ? "" : clean(row.portion_description)),
});

const trNames = JSON.parse(await readFile(TR_NAMES, "utf8"));
const all = [...foundation, ...sr, ...fndds];
const ids = new Set(all.map((row) => row.id));
const unknown = Object.keys(trNames).filter((id) => !ids.has(id));

if (unknown.length > 0) {
  console.error(`tr-names.json içinde veri setinde olmayan ${unknown.length} id var: ${unknown.slice(0, 10).join(", ")}`);
  process.exit(1);
}

// Satır biçimi: [id, İngilizce ad, Türkçe ad | null, Türkçe takma adlar, kcal, protein, karbonhidrat, yağ, porsiyonlar].
// Değerler 100 g (içeceklerde 100 g ≈ 100 ml) başınadır; porsiyonlar [etiket, gram].
const foods = all.map((row) => {
  const tr = trNames[row.id];
  return [row.id, row.en, tr?.name ?? null, tr?.aliases ?? [], row.kcal, row.protein, row.carbs, row.fat, row.portions];
});

const output = {
  source: "USDA FoodData Central (SR Legacy 2018-04, Foundation 2026-04-30, FNDDS 2024-10-31)",
  foods,
};

await writeFile(OUTPUT, `${JSON.stringify(output)}\n`);
console.log(
  `${foods.length} gıda yazıldı (Foundation ${foundation.length}, SR ${sr.length}, FNDDS ${fndds.length}); ` +
    `Türkçe adlı ${foods.filter((row) => row[2]).length}.`,
);
