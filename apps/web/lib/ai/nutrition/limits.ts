// Öğün kalemi sınırları. Bağımlılıksız tutulur; hem sunucu ayrıştırıcısı hem tarayıcıdaki onay kartı kullanır.
// Sınırlar ve yuvarlama, beslenme şemasının (20261020120000_add_nutrition) meal_entries/foods check'leri ve
// numeric hassasiyetleriyle aynıdır; onaylanan kalem RPC'ye dönüştürülmeden yazılabilsin.

export const MAX_MEAL_TEXT_LENGTH = 1000;
export const MAX_MEAL_ITEMS = 30;

export const MEAL_ITEM_LIMITS = {
  nameLength: 120,
  unitLength: 30,
  maxQuantity: 10000,
  maxGrams: 5000,
  maxKcal: 10000,
  maxMacroGrams: 1000,
} as const;
