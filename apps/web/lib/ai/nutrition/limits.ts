// Öğün kalemi sınırları. Bağımlılıksız tutulur; hem sunucu ayrıştırıcısı hem tarayıcıdaki onay kartı kullanır.
// Sınırlar ve yuvarlama, beslenme şemasının (20261020120000_add_nutrition) meal_entries/foods check'leri ve
// numeric hassasiyetleriyle aynıdır; onaylanan kalem RPC'ye dönüştürülmeden yazılabilsin.

export const MAX_MEAL_TEXT_LENGTH = 1000;
export const MAX_MEAL_ITEMS = 30;

/** Adetle sayılan birimler: kalemin gramı "1 adet ≈ X g" gibi birim başına düşünülür. */
export const COUNT_UNITS: ReadonlySet<string> = new Set([
  "adet", "tane", "dilim", "kase", "bardak", "su bardağı", "çay bardağı", "kaşık", "yemek kaşığı", "tatlı kaşığı",
  "porsiyon", "şişe", "kutu", "paket",
]);

export const MEAL_ITEM_LIMITS = {
  nameLength: 120,
  unitLength: 30,
  maxQuantity: 10000,
  maxGrams: 5000,
  maxKcal: 10000,
  maxMacroGrams: 1000,
} as const;
