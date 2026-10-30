// Open Food Facts ürün cevabının (API v2) barkod sonucu için çözümlenmesi. Saf fonksiyonlar; ağ çağrısı route'tadır.
// Değerler 100 g ya da 100 ml başınadır. Kalori yoksa ya da değerler gerçek dışıysa ürün "eksik" sayılır ve kullanıcı
// etiket fotoğrafına yönlendirilir.

/** OFF kalorisi ile makrolardan hesaplanan kalori arasındaki izinli fark: en az bu kcal ya da bu oran. */
const KCAL_TOLERANCE_MIN = 40;
const KCAL_TOLERANCE_RATIO = 0.35;

export const BARCODE_PATTERN = /^[0-9]{8,14}$/;
export const OPEN_FOOD_FACTS_FIELDS = [
  "product_name",
  "product_name_tr",
  "generic_name",
  "brands",
  "quantity",
  "product_quantity",
  "product_quantity_unit",
  "serving_quantity",
  "nutrition_data_per",
  "nutriments",
].join(",");

export type BarcodeProduct = {
  barcode: string;
  name: string;
  brand: string | null;
  unit: "g" | "ml";
  per100: { kcal: number; protein_g: number; carbs_g: number; fat_g: number };
  /** Paketin tamamı (g ya da ml); varsayılan miktar budur. */
  packageAmount: number | null;
  servingAmount: number | null;
  /** Ürün kullanıcının kütüphanesinden geldiyse kütüphane kalemi. */
  libraryFoodId: string | null;
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function readNumber(value: unknown) {
  const number = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value.replace(",", ".")) : Number.NaN;
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function readText(value: unknown, max = 120) {
  return typeof value === "string" && value.trim() ? value.replace(/\s+/g, " ").trim().slice(0, max) : null;
}

const round1 = (value: number) => Math.round(value * 10) / 10;

/** "330 ml", "1 L", "500g" → { amount, unit }; okunamazsa null. */
export function parseQuantity(text: string | null): { amount: number; unit: "g" | "ml" } | null {
  const match = text?.toLowerCase().replace(",", ".").match(/(\d+(?:\.\d+)?)\s*(kg|g|gr|ml|cl|l|lt)\b/);
  if (!match) return null;
  const amount = Number(match[1]);
  const unit = match[2];
  if (!Number.isFinite(amount) || amount <= 0) return null;
  if (unit === "kg") return { amount: amount * 1000, unit: "g" };
  if (unit === "l" || unit === "lt") return { amount: amount * 1000, unit: "ml" };
  if (unit === "cl") return { amount: amount * 10, unit: "ml" };
  return { amount, unit: unit === "ml" ? "ml" : "g" };
}

/** OFF ürün nesnesinden barkod sonucu; kalori yoksa ya da sınır dışıysa null. */
export function toBarcodeProduct(barcode: string, product: unknown): BarcodeProduct | null {
  if (!isRecord(product)) return null;
  const nutriments = isRecord(product.nutriments) ? product.nutriments : {};
  const kj = readNumber(nutriments["energy-kj_100g"]) ?? readNumber(nutriments.energy_100g);
  const kcal = readNumber(nutriments["energy-kcal_100g"]) ?? (kj === null ? null : kj / 4.184);
  const protein = readNumber(nutriments.proteins_100g) ?? 0;
  const carbs = readNumber(nutriments.carbohydrates_100g) ?? 0;
  const fat = readNumber(nutriments.fat_100g) ?? 0;
  const name = readText(product.product_name_tr) ?? readText(product.product_name) ?? readText(product.generic_name);

  // Saf yağ ~900 kcal/100 g; şurup ve yağ gibi yoğun sıvılar için 100 ml'de 1300'e kadar izin verilir.
  if (kcal === null || kcal > 1300 || Math.max(protein, carbs, fat) > 150 || !name) return null;
  // Kalori makrolarla (4/4/9) tutarsızsa (ör. kcal 0 girilmiş) yanlış değer kütüphaneye yazılıp kalıcılaşmasın: eksik
  // sayılır, kullanıcı etiketi çeker. Lif, alkol ve poliol farkı için geniş pay bırakılır.
  const fromMacros = 4 * protein + 4 * carbs + 9 * fat;
  if (Math.abs(kcal - fromMacros) > Math.max(KCAL_TOLERANCE_MIN, KCAL_TOLERANCE_RATIO * Math.max(kcal, fromMacros))) return null;

  const declared = readText(product.quantity);
  const parsedQuantity =
    readNumber(product.product_quantity) !== null && /^(g|ml)$/i.test(String(product.product_quantity_unit ?? ""))
      ? { amount: readNumber(product.product_quantity) as number, unit: String(product.product_quantity_unit).toLowerCase() as "g" | "ml" }
      : parseQuantity(declared);
  const per = String(product.nutrition_data_per ?? "").toLowerCase();
  const unit: "g" | "ml" = per.includes("ml") ? "ml" : (parsedQuantity?.unit ?? "g");
  // Yuvarlamadan sonra sınanır: 0,49 g'lık porsiyon (ör. tek draje) 0'a düşüp kaydı bozmasın.
  const serving = Math.round(readNumber(product.serving_quantity) ?? 0);
  const packageAmount = Math.round(parsedQuantity?.amount ?? 0);

  return {
    barcode,
    name,
    brand: readText(String(product.brands ?? "").split(",")[0], 60),
    unit,
    per100: { kcal: Math.round(kcal), protein_g: round1(protein), carbs_g: round1(carbs), fat_g: round1(fat) },
    packageAmount: packageAmount > 0 && packageAmount <= 5000 ? packageAmount : null,
    servingAmount: serving > 0 && serving <= 5000 ? serving : null,
    libraryFoodId: null,
  };
}
