// Platformun kapatma isteği (CloseWatcher; Chrome/Edge 120+): Android'de geri hareketi ya da tuşu, masaüstünde Esc.
// Açık katman (panel, kamera, palet, ada) geriye basılınca sayfadan çıkmak (yazılan metin, çekilen fotoğraf kaybolur)
// ya da kökte PWA'yı kapatmak yerine yalnız kendini kapatır. Destek yoksa (Safari/iOS; iOS PWA'sında geri hareketi zaten
// yok) hiçbir şey kurulmaz, davranış eskisi gibi kalır.
//
// - Esc: katmanların keydown dinleyicisi Esc'i işler ve preventDefault eder. İptal edilen keydown kapatma isteği üretmez;
//   katman tek yoldan, bir kez kapanır. İzleyici böylece geri hareketini (ve Esc'i hiçbir katman işlemediyse) alır.
// - Sıra: izleyiciler katman açılırken kurulur; tarayıcının yığını açılış sırasıdır, geri yalnız en üsttekini kapatır.
// - Programla kapanış (düğme, perde, sürükleme, Esc): katman kapanınca izleyici yok edilir (dönen fonksiyon); edilmezse
//   sonraki geri basışını yutardı.
// - Kötüye kullanım kuralı: kullanıcı etkileşimi olmadan kurulan izleyici öncekiyle aynı gruba girer ve tek geri ikisini
//   birden kapatır. Dokunarak açılan katmanlar ayrı gruptadır; etkileşimsiz açılan ilk katman (ör. ?add=task) da kendi
//   grubunu kurar.

type CloseWatcherLike = EventTarget & { destroy(): void };
type CloseWatcherConstructor = new () => CloseWatcherLike;

const noop = () => {};

/** Kapatma isteğinde `onClose` çağrılır. Dönen fonksiyon izleyiciyi bırakır (katman başka yoldan kapanınca çağrılmalı). */
export function watchCloseRequest(onClose: () => void): () => void {
  const CloseWatcher = (globalThis as { CloseWatcher?: CloseWatcherConstructor }).CloseWatcher;
  if (typeof CloseWatcher !== "function") return noop;

  let watcher: CloseWatcherLike;
  try {
    watcher = new CloseWatcher();
  } catch {
    // Belge etkin değilse kurulamaz: geri davranışı eskisi gibi kalır.
    return noop;
  }
  watcher.addEventListener("close", () => onClose());
  return () => watcher.destroy();
}
