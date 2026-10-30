// "Kayıtlı öğünler" listesinin (kişisel `foods` kütüphanesi) istemci tarafı güncellemeleri: iyimser silme, hata ya da
// "Geri al" sonrası eski yerine koyma ve silinen satırın düğmesi kalkınca odağın gideceği kalem. Saf: React'e ve
// Supabase'e bağlı değildir.

type Identified = { id: string };

/** Kalemi listeden çıkarır. */
export function withoutLibraryFood<T extends Identified>(list: readonly T[], id: string): T[] {
  return list.filter((food) => food.id !== id);
}

/**
 * Kalemi eski sırasına koyar; liste o arada kısaldıysa sona ekler. Aynı kimlikli kalem zaten varsa önce o çıkarılır:
 * geri alma `upsert_food` ile yazılır ve aynı barkodlu ya da aynı adlı mevcut satırı dönebilir (listede kopya olmaz).
 */
export function withLibraryFood<T extends Identified>(list: readonly T[], food: T, index: number): T[] {
  const rest = withoutLibraryFood(list, food.id);
  const at = Math.min(Math.max(0, Math.trunc(index)), rest.length);
  return [...rest.slice(0, at), food, ...rest.slice(at)];
}

/**
 * Silinen satırın düğmesi DOM'dan kalkınca odağın gideceği kalem: sonraki, yoksa önceki. Liste boşalıyorsa ya da kalem
 * listede yoksa null (çağıran başka bir hedefe odaklar). Tam listeyle çağrılır: görünen ilk N kalemin sonuncusu
 * silinince sıradaki kalem görünür olur ve odak ona gider.
 */
export function libraryFocusAfterRemoval<T extends Identified>(list: readonly T[], id: string): string | null {
  const index = list.findIndex((food) => food.id === id);
  if (index < 0) return null;
  return list[index + 1]?.id ?? list[index - 1]?.id ?? null;
}
