// Sayfa paketinde gömülen değerler (next.config.ts `env` ve NEXT_PUBLIC_* değişkenleri). Service worker paketine env
// gömülmez (Next'in worker derlemesi `process.env` değiştirmez); worker bu değerleri sayfadan mesajla öğrenir
// (lib/sw/client.ts → lumimate:config). `process.env.X` yazımı bilinçlidir: derleyici yalnız bu biçimi değiştirir.

/** Yayın kimliği (next.config.ts: Vercel commit/deploy kimliği ya da yerel derleme anı); worker önbellek adlarında kullanır. */
export const APP_BUILD: string = process.env.NEXT_PUBLIC_APP_BUILD || "dev";

/**
 * Kapatma yolu (tam): `NEXT_PUBLIC_PUSH_DISABLED=1` ile yayın. Sayfa açılışta service worker kaydını ve bütün
 * önbellekleri siler: bildirim, çevrimdışı açılış ve fotoğraf paylaşımı birlikte kalkar.
 */
export function workerKilled(): boolean {
  return process.env.NEXT_PUBLIC_PUSH_DISABLED === "1";
}

/**
 * Önbellek ve paylaşım yakalama açık mı. `NEXT_PUBLIC_OFFLINE_DISABLED=1` ile yayında kapanır: worker önbellekleri siler
 * ve istekleri olduğu gibi ağa bırakır, bildirimler çalışmaya devam eder. Geliştirme sunucusunda hiç açılmaz (dev
 * parçaları hash'siz; eski kod sunulmasın).
 */
export function offlineCachingEnabled(): boolean {
  return process.env.NODE_ENV === "production" && process.env.NEXT_PUBLIC_OFFLINE_DISABLED !== "1";
}
