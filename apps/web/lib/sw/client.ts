import { APP_BUILD, offlineCachingEnabled, workerKilled } from "./config";
import { CONFIG_MESSAGE, isAppCache, LOGOUT_MESSAGE, parseCacheName, SHARE_CACHE, SHELL_READY_MESSAGE } from "./rules";
import { SHARE_ID_PATTERN, shareEntryPath } from "./share";

// Sayfa tarafı: service worker kaydı, kapatma yolu, çıkışta kabuk önbelleğinin silinmesi ve paylaşılan fotoğrafın
// alınması. Worker bildirim izninden bağımsız olarak her dashboard açılışında kaydedilir (components/layout/AppWorkerSync).

export function appWorkerSupported(): boolean {
  return typeof navigator !== "undefined" && "serviceWorker" in navigator;
}

export { workerKilled };

/**
 * Service worker'ı kaydeder (kapsam "/"). Next bu çağrıdaki dosyayı ayrı paket olarak derler; aynı adresle tekrar kayıt
 * güncelleme denetimidir. updateViaCache "none": worker betiği HTTP önbelleğinden okunmaz.
 */
export function registerAppWorker() {
  return navigator.serviceWorker.register(new URL("./service-worker.ts", import.meta.url), {
    scope: "/",
    updateViaCache: "none",
  });
}

async function deleteCaches(filter: (name: string) => boolean): Promise<void> {
  if (typeof caches === "undefined") return;
  const names = await caches.keys();
  await Promise.all(names.filter(filter).map((name) => caches.delete(name)));
}

/** Kapatma yolu: bu uygulamanın service worker kayıtları ve bütün önbellekleri silinir. */
export async function removeAppWorker(): Promise<void> {
  if (!appWorkerSupported()) return;
  const registrations = await navigator.serviceWorker.getRegistrations();
  await Promise.all(registrations.map((registration) => registration.unregister()));
  await deleteCaches(isAppCache).catch(() => undefined);
}

async function activeWorker(): Promise<ServiceWorker | null> {
  try {
    const registration = await navigator.serviceWorker.getRegistration("/");
    return registration?.active ?? null;
  } catch {
    return null;
  }
}

/**
 * Kabuk açıldı. Worker önce yapılandırmayı alır (yayın kimliği, önbellek açık mı; worker paketine env gömülmez), sonra
 * kabuğun sahibini öğrenir (başka kullanıcıysa öncekinin kabuklarını siler) ve gerekirse sekmeleri arka planda önbelleğe
 * alır. Mesajlar sırayla işlenir.
 */
export async function announceShell(userId: string): Promise<void> {
  const registration = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 10_000)),
  ]);
  const worker = registration?.active;
  if (!worker) return;
  worker.postMessage({ type: CONFIG_MESSAGE, build: APP_BUILD, caching: offlineCachingEnabled() });
  worker.postMessage({ type: SHELL_READY_MESSAGE, userId });
}

/**
 * Çıkış: bu cihazdaki kabuklar ve bekleyen paylaşılan fotoğraf silinir (worker'a da söylenir; arka plandaki önbellek
 * işi yazmadan durur). Statik dosyalar kişisel değildir, kalır.
 */
export async function forgetShellOnThisDevice(): Promise<void> {
  if (!appWorkerSupported()) return;
  (await activeWorker())?.postMessage({ type: LOGOUT_MESSAGE });
  await deleteCaches((name) => parseCacheName(name)?.kind === "pages" || name === SHARE_CACHE).catch(() => undefined);
}

function shareKey(id: string) {
  return new URL(shareEntryPath(id), window.location.origin).href;
}

/** Paylaş menüsünden gelen fotoğrafı alır ve önbellekten siler; yoksa ya da okunamazsa null. */
export async function takeSharedPhoto(id: string): Promise<File | null> {
  if (!SHARE_ID_PATTERN.test(id) || typeof caches === "undefined") return null;
  try {
    const cache = await caches.open(SHARE_CACHE);
    const response = await cache.match(shareKey(id));
    if (!response) return null;
    const blob = await response.blob();
    await cache.delete(shareKey(id));
    let name = "paylasilan-fotograf";
    try {
      name = decodeURIComponent(response.headers.get("x-lumimate-name") ?? "") || name;
    } catch {
      // Bozuk ad: varsayılan kalır.
    }
    return new File([blob], name, { type: blob.type || response.headers.get("content-type") || "image/jpeg" });
  } catch {
    return null;
  }
}

/** Kullanılmayacak paylaşılan fotoğrafı siler (ör. Beslenme hedefleri kurulmamış). */
export async function discardSharedPhoto(id: string): Promise<void> {
  if (!SHARE_ID_PATTERN.test(id) || typeof caches === "undefined") return;
  try {
    await (await caches.open(SHARE_CACHE)).delete(shareKey(id));
  } catch {
    // Silinemezse worker 24 saat sonra atar.
  }
}
