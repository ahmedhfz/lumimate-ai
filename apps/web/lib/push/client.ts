import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@lumimate/shared";

// Tarayıcı tarafı: service worker kaydı, bu cihazın push aboneliği ve sunucudaki kayıtla eşitleme.
//
// - "Bu cihazda açık" = bildirim izni verildi + bu cihazda açma kararı (localStorage bayrağı) + abonelik var.
// - pushsubscriptionchange güvenilir olmadığı için her uygulama açılışında abonelik sunucuya yeniden yazılır (upsert);
//   VAPID anahtarı değiştiyse eski abonelik bırakılıp yenisi alınır.
// - Kapatma yolu: NEXT_PUBLIC_PUSH_DISABLED=1 (ya da public anahtar yok) iken açılışta service worker kaydı silinir ve
//   Ayarlar bölümü kullanılamaz görünür. Bozuk bir worker'ı geri çekmek için env değiştirilip yeniden yayınlanır.

type AppSupabaseClient = SupabaseClient<Database>;

const DEVICE_FLAG_KEY = "lumimate:push-device";

export type PushDeviceState = "unsupported" | "ios-install" | "unconfigured" | "denied" | "off" | "on";

export function pushPublicKey(): string | null {
  if (process.env.NEXT_PUBLIC_PUSH_DISABLED === "1") return null;
  const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  return key ? key : null;
}

function isIos() {
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

export function isAndroid() {
  return typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);
}

/** Tarayıcı push destekliyor mu? iOS'ta yalnız ana ekrana eklenmiş uygulama destekler. */
export function detectPushSupport(): "supported" | "unsupported" | "ios-install" {
  if (typeof window === "undefined" || typeof navigator === "undefined") return "unsupported";
  if ("serviceWorker" in navigator && "PushManager" in window && "Notification" in window) return "supported";
  return isIos() ? "ios-install" : "unsupported";
}

function readDeviceFlag() {
  try {
    return window.localStorage.getItem(DEVICE_FLAG_KEY) === "1";
  } catch {
    return false;
  }
}

function writeDeviceFlag(on: boolean) {
  try {
    if (on) window.localStorage.setItem(DEVICE_FLAG_KEY, "1");
    else window.localStorage.removeItem(DEVICE_FLAG_KEY);
  } catch {
    // Depolama kapalıysa bayrak tutulamaz; açılışta eşitleme yapılmaz, abonelik yine çalışır.
  }
}

/** VAPID public anahtarı (base64url) → applicationServerKey baytları. */
export function urlBase64ToUint8Array(value: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let index = 0; index < raw.length; index += 1) bytes[index] = raw.charCodeAt(index);
  return bytes;
}

function bytesToBase64Url(buffer: ArrayBuffer) {
  let binary = "";
  for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Abonelik bu public anahtarla mı alınmış? Tarayıcı anahtarı vermiyorsa eşleşiyor sayılır. */
export function subscriptionUsesKey(subscription: PushSubscription, publicKey: string) {
  const current = subscription.options?.applicationServerKey;
  if (!current) return true;
  return bytesToBase64Url(current) === publicKey.replace(/=+$/, "");
}

/**
 * Service worker'ı kaydeder (kapsam "/"). Next bu çağrıdaki dosyayı ayrı paket olarak derler; aynı adresle tekrar
 * kayıt güncelleme denetimidir. updateViaCache "none": worker betiği HTTP önbelleğinden okunmaz.
 */
export function registerPushWorker() {
  return navigator.serviceWorker.register(new URL("./service-worker.ts", import.meta.url), {
    scope: "/",
    updateViaCache: "none",
  });
}

async function existingRegistration() {
  try {
    return (await navigator.serviceWorker.getRegistration("/")) ?? null;
  } catch {
    return null;
  }
}

/** Kapatma yolu: bu uygulamanın service worker kayıtlarını siler (uygulamada başka worker yok). */
export async function unregisterPushWorkers() {
  const registrations = await navigator.serviceWorker.getRegistrations();
  await Promise.all(registrations.map((registration) => registration.unregister()));
}

async function readyRegistration() {
  await registerPushWorker();
  return navigator.serviceWorker.ready;
}

async function ensureSubscription(registration: ServiceWorkerRegistration, publicKey: string) {
  let subscription = await registration.pushManager.getSubscription();
  let replacedEndpoint: string | null = null;

  if (subscription && !subscriptionUsesKey(subscription, publicKey)) {
    replacedEndpoint = subscription.endpoint;
    await subscription.unsubscribe().catch(() => false);
    subscription = null;
  }

  subscription ??= await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(publicKey),
  });

  return { subscription, replacedEndpoint };
}

async function saveSubscription(supabase: AppSupabaseClient, subscription: PushSubscription) {
  const json = subscription.toJSON();
  const p256dh = json.keys?.p256dh;
  const auth = json.keys?.auth;
  if (!json.endpoint || !p256dh || !auth) throw new Error("push subscription is incomplete");

  const { error } = await supabase.rpc("upsert_push_subscription", {
    p_endpoint: json.endpoint,
    p_p256dh: p256dh,
    p_auth: auth,
  });
  if (error) throw new Error(error.code ? `upsert_push_subscription ${error.code}` : "upsert_push_subscription");
}

async function forgetEndpoint(supabase: AppSupabaseClient, endpoint: string) {
  const { error } = await supabase.rpc("delete_push_subscription", { p_endpoint: endpoint });
  if (error) throw new Error(error.code ? `delete_push_subscription ${error.code}` : "delete_push_subscription");
}

/** Bu cihazın bildirim durumu (Ayarlar bölümü). */
export async function readPushDeviceState(): Promise<PushDeviceState> {
  const support = detectPushSupport();
  if (support !== "supported") return support;
  if (!pushPublicKey()) return "unconfigured";
  if (Notification.permission === "denied") return "denied";
  if (Notification.permission !== "granted" || !readDeviceFlag()) return "off";
  const registration = await existingRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  return subscription ? "on" : "off";
}

/** Bu cihazın aboneliğinin endpoint'i (deneme bildirimi); yoksa null. */
export async function currentPushEndpoint() {
  const registration = await existingRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  return subscription?.endpoint ?? null;
}

export type EnablePushResult = "on" | "denied" | "dismissed" | "unavailable";

/**
 * Bu cihazda bildirimleri açar. Bir düğme tıklamasından çağrılmalı: izin isteği ilk iştir (kullanıcı etkileşimi
 * gerekir). Reddedilirse uygulama yeniden soramaz; kullanıcı izni tarayıcı ayarından açar. Abonelik ya da kayıt
 * başarısızsa hata fırlatır.
 */
export async function enablePushOnThisDevice(supabase: AppSupabaseClient): Promise<EnablePushResult> {
  const publicKey = pushPublicKey();
  if (detectPushSupport() !== "supported" || !publicKey) return "unavailable";

  const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
  if (permission === "denied") return "denied";
  if (permission !== "granted") return "dismissed";

  const registration = await readyRegistration();
  const { subscription, replacedEndpoint } = await ensureSubscription(registration, publicKey);
  await saveSubscription(supabase, subscription);
  if (replacedEndpoint) await forgetEndpoint(supabase, replacedEndpoint).catch(() => undefined);
  writeDeviceFlag(true);
  return "on";
}

/** Bu cihazda bildirimleri kapatır: sunucudaki kayıt silinir, abonelik bırakılır. */
export async function disablePushOnThisDevice(supabase: AppSupabaseClient) {
  writeDeviceFlag(false);
  if (detectPushSupport() !== "supported") return;
  const registration = await existingRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;

  try {
    await forgetEndpoint(supabase, subscription.endpoint);
  } finally {
    // Sunucu silinemese de (çevrimdışı) abonelik bırakılır; push servisi sonraki gönderimde 410 döner ve kayıt silinir.
    await subscription.unsubscribe().catch(() => false);
  }
}

/**
 * Uygulama açılışında eşitleme. Kapatma yolu açıksa worker kaydı silinir. Bu cihazda açıksa ve izin sürüyorsa
 * abonelik (gerekirse yenilenip) sunucuya yazılır; izin geri alındıysa bayrak kalkar ve kayıt silinir.
 */
export async function syncPushOnThisDevice(supabase: AppSupabaseClient) {
  if (detectPushSupport() !== "supported") return;

  const publicKey = pushPublicKey();
  if (!publicKey) {
    await unregisterPushWorkers();
    return;
  }

  if (!readDeviceFlag()) return;

  if (Notification.permission !== "granted") {
    writeDeviceFlag(false);
    const endpoint = await currentPushEndpoint();
    if (endpoint) await forgetEndpoint(supabase, endpoint).catch(() => undefined);
    return;
  }

  const registration = await readyRegistration();
  const { subscription, replacedEndpoint } = await ensureSubscription(registration, publicKey);
  await saveSubscription(supabase, subscription);
  if (replacedEndpoint) await forgetEndpoint(supabase, replacedEndpoint).catch(() => undefined);
}
