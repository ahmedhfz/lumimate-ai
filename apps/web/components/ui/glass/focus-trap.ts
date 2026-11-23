// Modal katmanların (Sheet, useOverlayLayer, onboarding katmanı) Tab tuzağı için ortak yardımcılar.
// Toast ayrı bir body portalındadır ve aria-modal katmanın dışında kalır. Açık toast tuzağa panelden sonra gelen ikinci
// bölge olarak katılır: panel açıkken çıkan "Geri al" klavyeyle de erişilebilir olur.

// tabindex="-1" taşıyan öğe sekme sırasında değildir (ör. panelin tutamacı, kayan seçimdeki seçili olmayan radyo):
// tuzağın ilk/son öğesi sayılmaz, sarınca odak oraya gitmez.
export const focusableSelector = `:is(${[
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]",
].join(",")}):not([tabindex='-1'])`;

export function focusableIn(container: HTMLElement) {
  return Array.from(container.querySelectorAll<HTMLElement>(focusableSelector)).filter(
    (element) => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== "hidden",
  );
}

/** Ekrandaki toast (Toast.tsx); kapalıysa null. */
export function openToastElement() {
  return document.querySelector<HTMLElement>('.lm-toast[data-state="open"]');
}

/** Açık toast'ın odaklanabilir öğeleri ("Geri al", kapat); toast kapalıysa boş. */
export function openToastFocusables() {
  const toast = openToastElement();
  return toast ? focusableIn(toast) : [];
}

export type TrapRegion<T> = {
  contains: (node: T) => boolean;
  /** Bölgenin sekme sırasındaki odaklanabilir öğeleri. */
  items: readonly T[];
};

/**
 * Tab tuzağında odağın taşınacağı öğe; null dönerse tarayıcının doğal sekme sırası kullanılır (bölge içinde ilerlerken).
 * - Bölgeler sırayla dolaşılır; sondan başa (Shift ile baştan sona) sarar.
 * - Bir bölgenin sınırından sonrakine açıkça geçilir: portallar DOM'da bitişik olmayabilir.
 * - Odak hiçbir bölgenin öğeleri arasında değilse ilk öğeye (Shift ile son öğeye) çekilir.
 * - `root` (panelin kendisi) odaktayken Shift+Tab son öğeye gider.
 */
export function trapTabTarget<T>(
  regions: readonly TrapRegion<T>[],
  active: T | null,
  backwards: boolean,
  root?: T,
): T | null {
  const filled = regions.filter((region) => region.items.length > 0);
  if (filled.length === 0) return null;
  const first = filled[0].items[0];
  const lastItems = filled[filled.length - 1].items;
  const last = lastItems[lastItems.length - 1];

  // Odak dışarıda ya da öğesi olmayan bir bölgede (ör. yalnız toast'ın öğesi varken panelin kendisi): uca çekilir.
  const index = active === null ? -1 : filled.findIndex((region) => region.contains(active));
  if (index === -1) return backwards ? last : first;
  if (backwards && (active === first || active === root)) return last;
  if (!backwards && active === last) return first;

  const items = filled[index].items;
  if (!backwards && active === items[items.length - 1]) return filled[index + 1].items[0];
  if (backwards && active === items[0]) {
    const previous = filled[index - 1].items;
    return previous[previous.length - 1];
  }
  return null;
}

/**
 * Modal katmanın Tab işleyicisi: önce kapsayıcının öğeleri, sonra açık toast'ınkiler. Odağı kendisi taşıdıysa olayın
 * varsayılanını engeller. Hiç odaklanabilir öğe yoksa false döner (çağıran kendi yedeğini uygular).
 */
export function handleTrapTab(event: KeyboardEvent, container: HTMLElement): boolean {
  const toast = openToastElement();
  const regions: TrapRegion<Element>[] = [{ contains: (node) => container.contains(node), items: focusableIn(container) }];
  if (toast) regions.push({ contains: (node) => toast.contains(node), items: focusableIn(toast) });
  if (regions.every((region) => region.items.length === 0)) return false;
  const target = trapTabTarget(regions, document.activeElement, event.shiftKey, container);
  if (target instanceof HTMLElement) {
    event.preventDefault();
    target.focus();
  }
  return true;
}
