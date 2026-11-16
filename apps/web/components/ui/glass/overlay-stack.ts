import { watchCloseRequest } from "./close-request";
import { lockPageScroll, unlockPageScroll } from "./scroll-lock";

// Açık modal katman yığını (Sheet, useOverlayLayer): Esc ve Tab tuzağı yalnız en üstteki katmanda çalışır;
// html[data-sheet-open] son katman kapanınca kalkar. Kaydırma kilidi komut paletiyle ortak yardımcıdadır (scroll-lock.ts).
// Her katman platformun kapatma isteğini de dinler (close-request.ts): izleyiciler yığınla aynı sırada kurulur, Android
// geri hareketi yalnız en üstteki katmanı kapatır; iç içe katmanlar (panelin üstünde kamera) birer birer kapanır.

const openStack: string[] = [];
const closeRequestReleases = new Map<string, () => void>();

export function isTopLayer(id: string) {
  return openStack[openStack.length - 1] === id;
}

/** Katman açıldı: yığının üstüne çıkar, sayfa kilitlenir; geri hareketinde `onCloseRequest` çağrılır. */
export function pushLayer(id: string, onCloseRequest: () => void) {
  if (openStack.includes(id)) return;
  if (openStack.length === 0) document.documentElement.dataset.sheetOpen = "true";
  openStack.push(id);
  lockPageScroll(id);
  closeRequestReleases.set(id, watchCloseRequest(onCloseRequest));
}

/** Katman kapandı (hangi yoldan olursa olsun) ya da bileşen kalktı: kilit ve kapatma isteği izleyicisi bırakılır. */
export function removeLayer(id: string) {
  const index = openStack.indexOf(id);
  if (index < 0) return;
  openStack.splice(index, 1);
  if (openStack.length === 0) delete document.documentElement.dataset.sheetOpen;
  unlockPageScroll(id);
  closeRequestReleases.get(id)?.();
  closeRequestReleases.delete(id);
}
