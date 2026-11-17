import {
  isAppPath,
  isTaskId,
  NOTIFICATION_BADGE,
  NOTIFICATION_ICON,
  parsePushPayload,
  PUSH_ACTION_TITLES,
  type PushAction,
} from "../push/payload";
import { createWorkerCore, type CacheStorageLike, type WorkerFetchEvent } from "./worker-core";

// LumiMate service worker'ı. Üç iş:
// 1. Bildirimler: `push` gelen yükü gösterir, `notificationclick` uygulamayı açar ya da "Tamamla" / "Yarına ertele" /
//    "+250 ml" eylemini uygulama açılmadan çalıştırır ("Öğün ekle" öğün ekleme panelini açar).
// 2. Çevrimdışı açılış: dashboard kabukları ve hash'li statik dosyalar önbellekte; uygulama ağsız soğuk açılır
//    (kurallar lib/sw/rules.ts, çekirdek lib/sw/worker-core.ts). Veri ve yazma kuyruğu sayfadadır (IndexedDB,
//    lib/offline); worker kuyruğa dokunmaz.
// 3. Paylaş menüsü: POST `/share` yakalanır; fotoğraf cihazdaki paylaşım önbelleğine yazılır ve Beslenme'de öğün
//    analizine açılır, metin görev paneline gider. Fotoğraf sunucuya gönderilmez.
//
// Next derlemesi bu dosyayı `navigator.serviceWorker.register(new URL("./service-worker.ts", import.meta.url))`
// çağrısından (lib/sw/client.ts) ayrı paket olarak `/_next/static/service-worker/` altına çıkarır ve
// `Service-Worker-Allowed: /` ekler (kapsam "/"). Bu pakete env gömülmez (`process.env` kullanılamaz): yayın kimliği ve
// önbelleğin açık olup olmadığı sayfadan mesajla gelir (lumimate:config). Kapatma yolları sayfadadır (lib/sw/config.ts).
//
// skipWaiting + clients.claim: yeni worker beklemeden devreye girer ve açık sayfaları üstlenir. Kurulu uygulama Android'de
// arka planda açık kaldığı için "bütün sekmeler kapanınca" anı neredeyse hiç gelmez; worker düzeltmesi ancak böyle hızla
// ulaşır. Güvenli: önbellekler worker sürümüne değil yayın kimliğine bağlıdır ve yeni worker eskisinin önbelleğini
// aynen kullanır; sayfa istekleri önbellekten değilse ağdan aynen geçer. İlk kurulumda claim, açık sayfanın paylaşım ve
// önbellek işini yeniden yükleme beklemeden başlatır.

type ExtendableEventLike = Event & { waitUntil(promise: Promise<unknown>): void };
type PushEventLike = ExtendableEventLike & { data: { json(): unknown } | null };
type NotificationLike = { data: unknown; close(): void };
type NotificationEventLike = ExtendableEventLike & { action: string; notification: NotificationLike };
type FetchEventLike = ExtendableEventLike & {
  request: Request;
  preloadResponse?: Promise<Response | undefined>;
  respondWith(response: Promise<Response>): void;
};
type MessageEventLike = ExtendableEventLike & { data: unknown };
type WindowClientLike = {
  url: string;
  focus(): Promise<WindowClientLike>;
  navigate(url: string): Promise<WindowClientLike | null>;
};
type ServiceWorkerScopeLike = {
  registration: ServiceWorkerRegistration;
  location: Location;
  caches: CacheStorage;
  clients: {
    matchAll(options: { type: "window"; includeUncontrolled: boolean }): Promise<readonly WindowClientLike[]>;
    openWindow(url: string): Promise<WindowClientLike | null>;
    claim(): Promise<void>;
  };
  skipWaiting(): Promise<void>;
  addEventListener(type: "install" | "activate", listener: (event: ExtendableEventLike) => void): void;
  addEventListener(type: "fetch", listener: (event: FetchEventLike) => void): void;
  addEventListener(type: "message", listener: (event: MessageEventLike) => void): void;
  addEventListener(type: "push", listener: (event: PushEventLike) => void): void;
  addEventListener(type: "notificationclick", listener: (event: NotificationEventLike) => void): void;
};

type NotificationOptionsWithActions = NotificationOptions & {
  actions?: { action: PushAction; title: string }[];
  timestamp?: number;
  renotify?: boolean;
};

type NotificationData = { url: string; taskId?: string };

const sw = self as unknown as ServiceWorkerScopeLike;
const ACTION_TIMEOUT_MS = 10_000;

const core = createWorkerCore({
  origin: sw.location.origin,
  caches: sw.caches as unknown as CacheStorageLike,
  fetch: (request, init) => fetch(request as Request | string, init),
});

sw.addEventListener("install", () => {
  void sw.skipWaiting();
});

sw.addEventListener("activate", (event) => {
  event.waitUntil(activate());
});

async function activate() {
  await core.activate().catch(() => undefined);
  // Gezinme ön yüklemesi: worker uyanırken sayfa isteği beklemeden başlar (ağ önce kabuk için).
  await sw.registration.navigationPreload?.enable().catch(() => undefined);
  await sw.clients.claim();
}

sw.addEventListener("fetch", (event) => {
  const response = core.handleFetch(event as unknown as WorkerFetchEvent);
  if (response) event.respondWith(response);
});

sw.addEventListener("message", (event) => {
  const work = core.handleMessage(event.data);
  if (work) event.waitUntil(work);
});

sw.addEventListener("push", (event) => {
  event.waitUntil(showPush(event));
});

sw.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(handleNotificationClick(event));
});

function readPushData(event: PushEventLike): unknown {
  try {
    return event.data?.json() ?? null;
  } catch {
    return null;
  }
}

// Her push görünür bir bildirim göstermeli (userVisibleOnly); bozuk yükte genel metin gösterilir.
async function showPush(event: PushEventLike) {
  const payload = parsePushPayload(readPushData(event));
  const data: NotificationData = { url: payload.url, ...(payload.taskId ? { taskId: payload.taskId } : {}) };
  const options: NotificationOptionsWithActions = {
    body: payload.body,
    tag: payload.tag,
    icon: NOTIFICATION_ICON,
    badge: NOTIFICATION_BADGE,
    lang: "tr",
    timestamp: Date.now(),
    data,
    // Aynı etiketli bildirimin yerine geçen hatırlatma (bitene kadar, su) telefonu yeniden uyarır; tag zorunludur.
    ...(payload.renotify ? { renotify: true } : {}),
    ...(payload.actions ? { actions: payload.actions.map((action) => ({ action, title: PUSH_ACTION_TITLES[action] })) } : {}),
  };
  await sw.registration.showNotification(payload.title, options);
}

function readNotificationData(value: unknown): NotificationData {
  const record = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  return {
    url: isAppPath(record.url) ? record.url : "/dashboard/today",
    ...(isTaskId(record.taskId) ? { taskId: record.taskId } : {}),
  };
}

async function handleNotificationClick(event: NotificationEventLike) {
  const data = readNotificationData(event.notification.data);
  const action = event.action;

  if ((action === "complete" || action === "postpone") && data.taskId) {
    if (await runAction({ action, taskId: data.taskId })) return;
    // Oturum yok ya da işlem başarısız: uygulama görevle açılır, kullanıcı oradan devam eder.
  } else if (action === "water") {
    if (await runAction({ action })) return;
    // Su eklenemedi: Beslenme açılır, kullanıcı oradan ekler.
  }

  // Dokunma ve "Öğün ekle": bildirimin adresi (öğün ekleme paneli için ?add=meal&meal=…).
  await openApp(data.url);
}

// Aynı origin'e fetch kullanıcının oturum çerezini taşır; route Origin'i ve oturumu doğrular.
async function runAction(body: { action: PushAction; taskId?: string }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ACTION_TIMEOUT_MS);
  try {
    const response = await fetch("/api/push/action", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

// Açık bir uygulama penceresi varsa öne getirip adrese götürür; yoksa yeni pencere açar.
async function openApp(path: string) {
  const target = new URL(path, sw.location.origin).href;
  const windows = await sw.clients.matchAll({ type: "window", includeUncontrolled: true });
  const existing = windows.find((client) => new URL(client.url).origin === sw.location.origin);

  if (existing) {
    try {
      const focused = await existing.focus();
      if (new URL(focused.url).href !== target) await focused.navigate(target);
      return;
    } catch {
      // navigate kontrol edilmeyen pencerede reddedilir; yeni pencere açılır.
    }
  }

  await sw.clients.openWindow(target);
}
