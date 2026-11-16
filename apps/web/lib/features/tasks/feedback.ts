import { isOnline } from "@/lib/offline/connectivity";

// Görev yazması başarısız olunca kullanıcıya gösterilen metinler (toast ve MutationResult.error). Ham sunucu/ağ hatası
// gösterilmez; çevrimdışıysa neden ("Bağlantı yok") söylenir, değilse çözüm ("Tekrar dene" düğmesi ya da cümlesi).

export type TaskAction =
  | "create"
  | "update"
  | "postpone"
  | "move"
  | "complete"
  | "reopen"
  | "delete"
  | "restore"
  | "stop-recurrence"
  | "update-recurrence";

// Tek görev ve çok görev (toplu erteleme gibi art arda hatalar tek bildirimde birleşir) için başlıklar.
const failureHeadline: Record<TaskAction, { one: string; many: (count: number) => string }> = {
  create: { one: "Görev eklenemedi", many: (count) => `${count} görev eklenemedi` },
  update: { one: "Değişiklik kaydedilemedi", many: (count) => `${count} değişiklik kaydedilemedi` },
  postpone: { one: "Görev ertelenemedi", many: (count) => `${count} görev ertelenemedi` },
  // Erteleme olmayan taşıma (önceki günden bugüne alma).
  move: { one: "Görev taşınamadı", many: (count) => `${count} görev taşınamadı` },
  complete: { one: "Görev tamamlanamadı", many: (count) => `${count} görev tamamlanamadı` },
  reopen: { one: "Görev yeniden açılamadı", many: (count) => `${count} görev yeniden açılamadı` },
  delete: { one: "Görev silinemedi", many: (count) => `${count} görev silinemedi` },
  restore: { one: "Görev geri yüklenemedi", many: (count) => `${count} görev geri yüklenemedi` },
  "stop-recurrence": { one: "Tekrar durdurulamadı", many: (count) => `${count} tekrar durdurulamadı` },
  "update-recurrence": { one: "Tekrar kaydedilemedi", many: (count) => `${count} tekrar kaydedilemedi` },
};

function headline(action: TaskAction, count: number) {
  return count > 1 ? failureHeadline[action].many(count) : failureHeadline[action].one;
}

/**
 * Uygulama çevrimdışıysa true: tarayıcının `offline` olayı ya da Supabase isteğinin ağ hatasıyla düşmesi
 * (lib/offline/connectivity.ts; `navigator.onLine` kaptif portalda yanıltır).
 */
export function isOffline(): boolean {
  return !isOnline();
}

/** "Tekrar dene" düğmeli hata toast'ının metni: düğme çözümü söyler, metin ne olduğunu (ve biliniyorsa nedenini). */
export function taskFailureToastText(action: TaskAction, offline = isOffline(), count = 1): string {
  return offline ? `Bağlantı yok · ${headline(action, count)}` : headline(action, count);
}

/** Düğmesiz yerlerde kullanılan cümle (veri katmanının döndürdüğü `error`): ne olduğunu ve ne yapılacağını söyler. */
export function taskFailureMessage(action: TaskAction, offline = isOffline()): string {
  return offline
    ? `Bağlantı yok. ${headline(action, 1)}, bağlanınca tekrar dene.`
    : `${headline(action, 1)}. Birazdan tekrar dene.`;
}
