// Yazılım klavyesi açık mı: saf hesap (use-keyboard-open.ts kullanır, birim testi tests/unit/keyboard-state.test.mjs).
//
// Viewport meta'sı `interactive-widget=resizes-content` (app/layout.tsx): Android Chrome'da (108+) klavye düzen
// viewport'unu küçültür, sabit katmanlar (alt menü, Asistan yazma alanı, paneller) klavyenin üstünde biter ve tarayıcı
// görünür alanı kaydırmaz. Klavye açıkken pencere, bu genişlikte görülen en büyük yükseklikten belirgin biçimde kısadır.
// iOS Safari `interactive-widget`'ı desteklemez: klavye yalnız visual viewport'u küçültür, `innerHeight` değişmez; burada
// "açık" hiç çıkmaz ve düzen eskisi gibi kalır.

/** Klavye sayılacak en küçük kısalma (CSS px). Adres çubuğunun gizlenip görünmesi ~56 px; telefon klavyesi ≥ ~180 px. */
export const KEYBOARD_MIN_SHRINK_PX = 120;

/** Yazılım klavyesi açmayan input türleri. */
const NON_TEXT_INPUT_TYPES = new Set(["button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit"]);

type FocusLike = {
  tagName?: string;
  type?: string;
  isContentEditable?: boolean;
  inputMode?: string;
};

/** Odaktaki öğe yazılım klavyesi açan bir yazı alanı mı (input metin türleri, textarea, contenteditable). */
export function isTextEntry(element: FocusLike | null | undefined) {
  if (!element) return false;
  if (element.inputMode === "none") return false;
  if (element.isContentEditable) return true;
  const tag = element.tagName?.toUpperCase();
  if (tag === "TEXTAREA") return true;
  if (tag === "INPUT") return !NON_TEXT_INPUT_TYPES.has((element.type ?? "text").toLowerCase());
  return false;
}

export type KeyboardTracker = {
  /** Ölçütün alındığı pencere genişliği (döndürünce ölçüt yeniden kurulur). */
  width: number;
  /** Bu genişlikte görülen en büyük pencere yüksekliği (klavyesiz yükseklik). */
  fullHeight: number;
  open: boolean;
};

export function initialKeyboardTracker(width: number, height: number): KeyboardTracker {
  return { width, fullHeight: height, open: false };
}

/**
 * Yeni ölçümle klavye durumu. Açılması için yazı alanı odakta ve pencere en az KEYBOARD_MIN_SHRINK_PX kısalmış olmalı.
 * Açıkken odak yazı alanından çıksa da (ör. paneldeki bir düğmeye dokunuldu) pencere kısa kaldıkça açık kalır: klavye
 * kapanırken alt menü onun üstünde bir an belirmez. Genişlik değişince (döndürme, pencere boyutu) ölçüt o anki
 * yükseklikten yeniden başlar; klavye açıkken döndürülürse kapanana kadar "açık" sayılmaz (eski düzen).
 */
export function nextKeyboardTracker(
  previous: KeyboardTracker,
  sample: { width: number; height: number; textEntry: boolean },
): KeyboardTracker {
  if (Math.abs(sample.width - previous.width) > 1) return initialKeyboardTracker(sample.width, sample.height);
  const fullHeight = Math.max(previous.fullHeight, sample.height);
  const shrunk = fullHeight - sample.height >= KEYBOARD_MIN_SHRINK_PX;
  return { width: sample.width, fullHeight, open: shrunk && (sample.textEntry || previous.open) };
}
