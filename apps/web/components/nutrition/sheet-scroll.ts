// Panel içi kaydırma: yalnız en yakın kaydırma kabı (panelin kayan gövdesi) kaydırılır. scrollIntoView bütün kaydırma
// kaplarını (taşmayı gizleyen ata kaplar dahil) hizalar; sabit başlıklı panelde panelin kendisini kaydırıp başlığı ve
// kapatma kontrolünü yukarı itebiliyordu.

/** Öğenin en yakın kaydırma kabı (overflow-y: auto | scroll); yoksa null. */
export function scrollContainerOf(element: HTMLElement): HTMLElement | null {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const overflow = getComputedStyle(node).overflowY;
    if (overflow === "auto" || overflow === "scroll") return node;
  }
  return null;
}

/** Öğenin kaptaki üst kenarının, kabın görünen üst kenarına uzaklığı (px). */
export function offsetInScroller(element: HTMLElement, scroller: HTMLElement) {
  return element.getBoundingClientRect().top - scroller.getBoundingClientRect().top - scroller.clientTop;
}

/** "Hareketi azalt" (uygulama ayarı ya da sistem): kaydırma anlık olur. */
function prefersInstantScroll() {
  return document.documentElement.hasAttribute("data-reduce-motion") || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Öğeyi kendi kaydırma kabında görünür yapar: "start" üst kenarı kabın üstünden `margin` aşağıya, "center" ortaya.
 * Kaydırma yumuşaktır; "Hareketi azalt"ta anlık (açık "smooth" seçeneği CSS'teki scroll-behavior kuralını aşar).
 */
export function scrollWithinSheet(element: HTMLElement, block: "start" | "center", margin = 16) {
  const scroller = scrollContainerOf(element);
  if (!scroller) return;
  const offset = offsetInScroller(element, scroller);
  const delta = block === "start" ? offset - margin : offset - (scroller.clientHeight - element.offsetHeight) / 2;
  scroller.scrollTo({ top: Math.max(0, scroller.scrollTop + delta), behavior: prefersInstantScroll() ? "auto" : "smooth" });
}
