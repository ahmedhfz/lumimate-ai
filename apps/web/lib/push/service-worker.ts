import { isAppPath, isTaskId, parsePushPayload, PUSH_ACTION_TITLES, type PushAction } from "./payload";

// LumiMate service worker'ı: yalnız bildirimler. `push` gelen yükü gösterir, `notificationclick` uygulamayı açar ya
// da "Tamamla" / "Yarına ertele" eylemini uygulama açılmadan çalıştırır. Bilinçli olarak `fetch` dinleyicisi ve
// önbellek yoktur (çevrimdışı ayrı iş); sayfa istekleri service worker'dan geçmez.
//
// Next derlemesi bu dosyayı `navigator.serviceWorker.register(new URL("./service-worker.ts", import.meta.url))`
// çağrısından ayrı paket olarak `/_next/static/service-worker/` altına çıkarır ve `Service-Worker-Allowed: /` ekler
// (kapsam "/"). Kayıt: lib/push/client.ts.

type ExtendableEventLike = Event & { waitUntil(promise: Promise<unknown>): void };
type PushEventLike = ExtendableEventLike & { data: { json(): unknown } | null };
type NotificationLike = { data: unknown; close(): void };
type NotificationEventLike = ExtendableEventLike & { action: string; notification: NotificationLike };
type WindowClientLike = {
  url: string;
  focus(): Promise<WindowClientLike>;
  navigate(url: string): Promise<WindowClientLike | null>;
};
type ServiceWorkerScopeLike = {
  registration: ServiceWorkerRegistration;
  location: Location;
  clients: {
    matchAll(options: { type: "window"; includeUncontrolled: boolean }): Promise<readonly WindowClientLike[]>;
    openWindow(url: string): Promise<WindowClientLike | null>;
    claim(): Promise<void>;
  };
  skipWaiting(): Promise<void>;
  addEventListener(type: "install" | "activate", listener: (event: ExtendableEventLike) => void): void;
  addEventListener(type: "push", listener: (event: PushEventLike) => void): void;
  addEventListener(type: "notificationclick", listener: (event: NotificationEventLike) => void): void;
};

type NotificationOptionsWithActions = NotificationOptions & {
  actions?: { action: PushAction; title: string }[];
  timestamp?: number;
};

type NotificationData = { url: string; taskId?: string };

const sw = self as unknown as ServiceWorkerScopeLike;
const ACTION_TIMEOUT_MS = 10_000;

sw.addEventListener("install", () => {
  void sw.skipWaiting();
});

sw.addEventListener("activate", (event) => {
  event.waitUntil(sw.clients.claim());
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
    icon: "/icons/icon-192.png",
    lang: "tr",
    timestamp: Date.now(),
    data,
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
    if (await runTaskAction(action, data.taskId)) return;
    // Oturum yok ya da işlem başarısız: uygulama görevle açılır, kullanıcı oradan devam eder.
  }

  await openApp(data.url);
}

// Aynı origin'e fetch kullanıcının oturum çerezini taşır; route Origin'i ve oturumu doğrular.
async function runTaskAction(action: PushAction, taskId: string) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ACTION_TIMEOUT_MS);
  try {
    const response = await fetch("/api/push/action", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, taskId }),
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
