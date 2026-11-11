// Çevrimdışı katmanın kullanıcı metinleri (sakin, kısa, Türkçe).

/** İnternet gerektiren eylemin devre dışı düğmesinin yanındaki not. */
export const ONLINE_REQUIRED = "İnternet gerekli";

/** Veri katmanının, çevrimdışıyken internet gerektiren yazmayı reddederken döndürdüğü cümle. */
export const ONLINE_REQUIRED_MESSAGE = "İnternet gerekli. Bağlanınca tekrar dene.";

/** Oturum yenilenmeden yazılamaz (kuyruk donuk). */
export const SESSION_REQUIRED_MESSAGE = "Oturumun yenilenmeli. Yeniden giriş yapıp tekrar dene.";

/** Tekrarlı görev eklemesi internet ister (ilk örneği ve sonrakileri sunucu üretir). */
export const RECURRING_ONLINE_MESSAGE = "Tekrarlı görev için internet gerekli. Bağlanınca tekrar dene.";

const timeFormat = new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });
const dayFormat = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", timeZone: "Europe/Istanbul" });

/** "Son güncelleme 14:32"; bugünden eskiyse gün de yazılır ("Son güncelleme 9 Kas 14:32"). */
export function lastUpdatedLabel(savedAt: number, now: number = Date.now()): string {
  const day = (time: number) => dayFormat.format(time);
  const time = timeFormat.format(savedAt);
  return day(savedAt) === day(now) ? `Son güncelleme ${time}` : `Son güncelleme ${day(savedAt)} ${time}`;
}
