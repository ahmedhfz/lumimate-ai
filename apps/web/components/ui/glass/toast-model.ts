// Toast'ın süre ve duyuru kuralları (Toast.tsx); DOM'dan bağımsız, birim testli.

const TOAST_MS = 5000;
// "Geri al"lı toast daha uzun kalır: klavye ve ekran okuyucu kullanıcısı düğmeye ulaşana kadar geri alma hakkı kaybolmasın.
const UNDO_TOAST_MS = 10000;

/** Otomatik kapanma süresi (fare üstündeyken ya da odaktayken sayılmaz). */
export function toastDurationMs(hasUndo: boolean) {
  return hasUndo ? UNDO_TOAST_MS : TOAST_MS;
}

/** Canlı bölgenin okuduğu metin: geri alınabilen toast düğmenin varlığını da duyurur. */
export function toastAnnouncement(text: string, undoLabel?: string) {
  return undoLabel ? `${text}. ${undoLabel} düğmesiyle geri alabilirsin.` : text;
}
