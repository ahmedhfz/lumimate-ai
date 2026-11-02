// Toast'ın süre ve duyuru kuralları (Toast.tsx); DOM'dan bağımsız, birim testli.

const TOAST_MS = 5000;
// Düğmeli ("Geri al" / "Tekrar dene") toast daha uzun kalır: klavye ve ekran okuyucu kullanıcısı düğmeye ulaşana kadar
// geri alma ya da yeniden deneme hakkı kaybolmasın.
const ACTION_TOAST_MS = 10000;
// Kısa onay (ör. "Görev geri yüklendi"): düğmesiz ve yalnız sonucu söyler.
const SHORT_TOAST_MS = 3000;

export type ToastActionKind = "undo" | "retry";

/** Otomatik kapanma süresi (fare üstündeyken ya da odaktayken sayılmaz). Düğmeli toast kısa olamaz. */
export function toastDurationMs(hasAction: boolean, short = false) {
  if (hasAction) return ACTION_TOAST_MS;
  return short ? SHORT_TOAST_MS : TOAST_MS;
}

/** Canlı bölgenin okuduğu metin: düğmeli toast düğmenin varlığını ve ne yaptığını da duyurur. */
export function toastAnnouncement(text: string, actionLabel?: string, actionKind: ToastActionKind = "undo") {
  if (!actionLabel) return text;
  return actionKind === "retry"
    ? `${text}. ${actionLabel} düğmesiyle yeniden deneyebilirsin.`
    : `${text}. ${actionLabel} düğmesiyle geri alabilirsin.`;
}
