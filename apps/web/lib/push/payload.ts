// Bildirim yükü: veritabanının kuyruğa yazdığı olgulardan (facts) bildirim metnini üretir ve service worker'ın
// gelen yükü doğrulamasını sağlar. Saf modül: gönderici route, service worker ve testler aynı kodu kullanır.
//
// Metinler kısa ve sakindir. Kilit ekranında görünebilecekleri için sağlık, kilo ya da kalori ayrıntısı yazılmaz;
// görev başlığı yazılır.

export const PUSH_KINDS = ["task_due", "streak_warning", "daily_summary", "test"] as const;
export type PushKind = (typeof PUSH_KINDS)[number];

export const PUSH_ACTIONS = ["complete", "postpone"] as const;
export type PushAction = (typeof PUSH_ACTIONS)[number];

/** Bildirim düğmelerinin metni. Erteleme görevi yarına taşır (uygulamadaki "Ertele" menüsünün ilk seçeneği). */
export const PUSH_ACTION_TITLES: Record<PushAction, string> = {
  complete: "Tamamla",
  postpone: "Yarına ertele",
};

/** Bildirimin büyük ikonu: renkli uygulama logosu. */
export const NOTIFICATION_ICON = "/icons/icon-192.png";
/**
 * Android durum çubuğu rozeti: logonun tek renk beyaz silueti, saydam zemin, 96 px (sistem yalnız alfa kanalını kullanır,
 * 24 dp'de gösterir; verilmezse Chrome kendi genel ikonunu koyar). Kaynak `public/assets/notification-badge.svg`.
 */
export const NOTIFICATION_BADGE = "/icons/badge-96.png";

export type PushPayload = {
  v: 1;
  kind: PushKind;
  title: string;
  body: string;
  /** Aynı etiketli bildirim öncekinin yerine geçer (tekrar gönderimde üst üste binmez). */
  tag: string;
  /** Dokununca açılacak uygulama içi adres ("/" ile başlar). */
  url: string;
  taskId?: string;
  actions?: PushAction[];
};

const FALLBACK_PAYLOAD: PushPayload = {
  v: 1,
  kind: "test",
  title: "LumiMate",
  body: "Yeni bir hatırlatman var.",
  tag: "lumimate",
  url: "/dashboard/today",
};

const TITLE_LIMIT = 80;
const BODY_LIMIT = 180;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^\d{2}:\d{2}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clip(value: string, limit: number) {
  const clean = value.replace(/\s+/g, " ").trim();
  return clean.length > limit ? `${clean.slice(0, limit - 1).trimEnd()}…` : clean;
}

function text(value: unknown) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

export function isPushKind(value: unknown): value is PushKind {
  return typeof value === "string" && (PUSH_KINDS as readonly string[]).includes(value);
}

export function isPushAction(value: unknown): value is PushAction {
  return typeof value === "string" && (PUSH_ACTIONS as readonly string[]).includes(value);
}

export function isTaskId(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

/** Görev detayını açan adres (Plan ekranı `?task=&date=`). */
export function taskUrl(taskId: string, dueDate: string) {
  const params = new URLSearchParams({ task: taskId });
  if (DATE_KEY_PATTERN.test(dueDate)) params.set("date", dueDate);
  return `/dashboard/plan?${params.toString()}`;
}

/**
 * Kuyruk satırının olgularından bildirim. Tanınmayan tür ya da eksik olguda null (gönderici satırı başarısız sayar).
 */
export function buildPushPayload(kind: unknown, facts: unknown): PushPayload | null {
  if (!isPushKind(kind)) return null;
  const data = isRecord(facts) ? facts : {};

  if (kind === "task_due") {
    const taskId = data.taskId;
    const title = text(data.title);
    if (!isTaskId(taskId) || !title) return null;
    const time = text(data.time);
    const dueDate = text(data.dueDate);
    return {
      v: 1,
      kind,
      title: clip(title, TITLE_LIMIT),
      body: TIME_PATTERN.test(time) ? `${time} · Başlama zamanı` : "Başlama zamanı",
      tag: `task-${taskId}`,
      url: taskUrl(taskId, dueDate),
      taskId,
      actions: ["complete", "postpone"],
    };
  }

  if (kind === "streak_warning") {
    const streak = typeof data.streak === "number" && Number.isInteger(data.streak) ? data.streak : 0;
    return {
      v: 1,
      kind,
      title: "Seri seni bekliyor",
      body:
        streak > 0
          ? `${streak} günlük serin var. Bugün bir görev bitir, seri sürsün.`
          : "Bugün bir görev bitir, seri sürsün.",
      tag: "streak-warning",
      url: "/dashboard/today",
    };
  }

  if (kind === "daily_summary") {
    const count = typeof data.count === "number" && Number.isInteger(data.count) ? data.count : 0;
    if (count < 1) return null;
    const firstTitle = text(data.firstTitle);
    const firstTime = text(data.firstTime);
    const first = firstTitle ? `${TIME_PATTERN.test(firstTime) ? `${firstTime} ` : ""}${firstTitle}` : "";
    const body =
      count === 1
        ? first
          ? `Bugün 1 görevin var: ${first}.`
          : "Bugün 1 görevin var."
        : first
          ? `Bugün ${count} görevin var. İlk iş: ${first}.`
          : `Bugün ${count} görevin var.`;
    return {
      v: 1,
      kind,
      title: "Bugünün planı",
      body: clip(body, BODY_LIMIT),
      tag: "daily-summary",
      url: "/dashboard/today",
    };
  }

  return {
    v: 1,
    kind,
    title: "LumiMate",
    body: "Bildirimler bu cihazda açık.",
    tag: "test",
    url: "/dashboard/settings",
  };
}

/** Uygulama içi göreli adres mi ("/x"; "//host" ya da şemalı adres değil). */
export function isAppPath(value: unknown): value is string {
  return typeof value === "string" && value.startsWith("/") && !value.startsWith("//") && !value.includes("\\");
}

/**
 * Service worker'a gelen yükü doğrular. Bozuk ya da eksik yükte de görünür bir bildirim gösterilmelidir
 * (userVisibleOnly), bu yüzden genel bir yedek yük döner.
 */
export function parsePushPayload(raw: unknown): PushPayload {
  if (!isRecord(raw) || raw.v !== 1 || !isPushKind(raw.kind)) return FALLBACK_PAYLOAD;
  const title = text(raw.title);
  if (!title) return FALLBACK_PAYLOAD;
  const taskId = isTaskId(raw.taskId) ? raw.taskId : undefined;
  const actions =
    taskId && Array.isArray(raw.actions) ? raw.actions.filter(isPushAction).slice(0, 2) : undefined;

  return {
    v: 1,
    kind: raw.kind,
    title: clip(title, TITLE_LIMIT),
    body: clip(text(raw.body), BODY_LIMIT),
    tag: text(raw.tag).slice(0, 64) || FALLBACK_PAYLOAD.tag,
    url: isAppPath(raw.url) ? raw.url : FALLBACK_PAYLOAD.url,
    ...(taskId ? { taskId } : {}),
    ...(actions && actions.length > 0 ? { actions } : {}),
  };
}
