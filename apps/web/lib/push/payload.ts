// Bildirim yükü: veritabanının kuyruğa yazdığı olgulardan (facts) bildirim metnini üretir ve service worker'ın
// gelen yükü doğrulamasını sağlar. Saf modül: gönderici route, service worker ve testler aynı kodu kullanır.
//
// Metinler kısa ve sakindir. Kilit ekranında görünebilecekleri için sağlık, kilo ya da kalori ayrıntısı yazılmaz
// (su ve öğün hatırlatması miktar ya da kalori söylemez); görev başlığı yazılır. Zaman her zaman saat olarak yazılır
// ("09:00'da başlıyor"), "10 dk sonra" gibi göreli değil: gecikmeli gelen bildirim yanlış bilgi vermez.

/**
 * Günü kapat bildiriminin açtığı adres: Bugün'deki "Günü kapat" paneli (lib/quick-entry.ts `closeDayHref` ile aynı;
 * bu modül bağımlılıksız kalsın diye kopyalanır, birim testi eşitliği denetler).
 */
export const DAY_CLOSE_URL = "/dashboard/today?close=day";

export const PUSH_KINDS = [
  "task_due",
  "streak_warning",
  "daily_summary",
  "test",
  "day_close",
  "weekly_review",
  "water_reminder",
  "meal_reminder",
] as const;
export type PushKind = (typeof PUSH_KINDS)[number];

/**
 * Bildirim düğmeleri. complete/postpone görev kimliği ister; water (bildirimden su ekle) ve meal (öğün ekleme
 * panelini aç) istemez. meal sunucuya gitmez, bildirimin adresini açar.
 */
export const PUSH_ACTIONS = ["complete", "postpone", "water", "meal"] as const;
export type PushAction = (typeof PUSH_ACTIONS)[number];
const TASK_ACTIONS: readonly PushAction[] = ["complete", "postpone"];

/** Bildirimdeki "+250 ml" düğmesinin eklediği su (bir bardak). */
export const WATER_ACTION_ML = 250;

/** Bildirim düğmelerinin metni. Erteleme görevi yarına taşır (uygulamadaki "Ertele" menüsünün ilk seçeneği). */
export const PUSH_ACTION_TITLES: Record<PushAction, string> = {
  complete: "Tamamla",
  postpone: "Yarına ertele",
  water: `+${WATER_ACTION_ML} ml`,
  meal: "Öğün ekle",
};

/** Görev bildiriminin aşaması: önceden, başlangıçta, bitene kadar yeniden. */
export type TaskReminderPhase = "early" | "start" | "repeat";

export const MEAL_REMINDER_MEALS = ["breakfast", "lunch", "dinner"] as const;
export type MealReminderMeal = (typeof MEAL_REMINDER_MEALS)[number];

const MEAL_TITLES: Record<MealReminderMeal, string> = {
  breakfast: "Kahvaltı",
  lunch: "Öğle yemeği",
  dinner: "Akşam yemeği",
};

/** Haftalık değerlendirme bildiriminin açtığı adres (panel yoksa İlerleme ekranı açılır). */
export const WEEKLY_REVIEW_URL = "/dashboard/progress?review=week";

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
  /**
   * Aynı etiketli bildirimin yerine geçerken telefon yeniden çalsın/titreşsin. Yoksa Chrome eskisini sessizce
   * değiştirir (ör. "bitene kadar" hatırlatması ya da dünden kalan aynı görevin bildirimi).
   */
  renotify?: true;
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

/** Öğün ekleme panelini o öğünle açan adres (Beslenme `?add=meal&meal=`). */
export function mealEntryUrl(meal: MealReminderMeal) {
  return `/dashboard/nutrition?add=meal&meal=${meal}`;
}

// Saatin okunuşundaki son sözcüğün bulunma eki: 09:00 "dokuz" → 'da, 14:15 "on beş" → 'te, 12:40 "kırk" → 'ta.
const DIGIT_SUFFIX = ["da", "de", "de", "te", "te", "te", "da", "de", "de", "da"] as const; // sıfır, bir … dokuz
const TENS_SUFFIX: Record<number, string> = { 1: "da", 2: "de", 3: "da", 4: "ta", 5: "de" }; // on, yirmi … elli

function locativeSuffix(value: number) {
  const ones = value % 10;
  if (value === 0 || ones !== 0) return DIGIT_SUFFIX[ones];
  return TENS_SUFFIX[value / 10] ?? "da";
}

/** "09:00" → "09:00'da", "14:15" → "14:15'te", "12:40" → "12:40'ta"; geçersiz saatte null. */
export function atClockTime(time: string): string | null {
  if (!TIME_PATTERN.test(time)) return null;
  const [hours, minutes] = time.split(":").map(Number);
  if (hours > 23 || minutes > 59) return null;
  return `${time}'${locativeSuffix(minutes === 0 ? hours : minutes)}`;
}

function taskReminderPhase(value: unknown): TaskReminderPhase {
  return value === "early" || value === "repeat" ? value : "start";
}

function taskReminderBody(phase: TaskReminderPhase, time: string) {
  const at = atClockTime(time);
  if (phase === "early") return at ? `${at} başlıyor` : "Birazdan başlıyor";
  if (phase === "repeat") return at ? `${at} başladı · Bitti mi?` : "Başladı · Bitti mi?";
  return TIME_PATTERN.test(time) ? `${time} · Başlama zamanı` : "Başlama zamanı";
}

function wholeNumber(value: unknown) {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : 0;
}

function isMealReminderMeal(value: unknown): value is MealReminderMeal {
  return typeof value === "string" && (MEAL_REMINDER_MEALS as readonly string[]).includes(value);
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
    // Eski kuyruk satırlarında aşama yoktur: başlangıç bildirimi.
    const phase = taskReminderPhase(data.phase);
    return {
      v: 1,
      kind,
      title: clip(title, TITLE_LIMIT),
      body: taskReminderBody(phase, time),
      tag: `task-${taskId}`,
      url: taskUrl(taskId, dueDate),
      taskId,
      actions: ["complete", "postpone"],
      renotify: true,
    };
  }

  if (kind === "day_close") {
    const open = wholeNumber(data.open);
    if (open < 1) return null;
    const streak = wholeNumber(data.streak);
    const tasks = open === 1 ? "açık görevi" : `${open} açık görevi`;
    return {
      v: 1,
      kind,
      title: "Günü kapat",
      body:
        streak > 0
          ? `${streak} günlük serin var. Bir görev bitir ya da ${tasks} yarına taşı.`
          : `Bugünden ${open} görev açık kaldı. Bitir ya da yarına taşı.`,
      tag: "day-close",
      url: DAY_CLOSE_URL,
      renotify: true,
    };
  }

  if (kind === "weekly_review") {
    const done = wholeNumber(data.done);
    return {
      v: 1,
      kind,
      title: "Haftalık değerlendirme",
      body: done > 0 ? `Bu hafta ${done} görev bitirdin. Haftana bir bak.` : "Haftana bir bak, gelecek haftayı planla.",
      tag: "weekly-review",
      url: WEEKLY_REVIEW_URL,
      renotify: true,
    };
  }

  if (kind === "water_reminder") {
    return {
      v: 1,
      kind,
      title: "Bir bardak su",
      body: "Bugünkü hedefinin biraz gerisindesin. İçtiysen buradan ekle.",
      tag: "water",
      url: "/dashboard/nutrition",
      actions: ["water"],
      renotify: true,
    };
  }

  if (kind === "meal_reminder") {
    const meal = data.meal;
    if (!isMealReminderMeal(meal)) return null;
    return {
      v: 1,
      kind,
      title: MEAL_TITLES[meal],
      body: "Henüz eklemedin. Bir fotoğraf ya da birkaç kelime yeter.",
      tag: `meal-${meal}`,
      url: mealEntryUrl(meal),
      actions: ["meal"],
      renotify: true,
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
  // Görev eylemleri yalnız görev kimliğiyle; su ve öğün eylemleri kimliksiz. Tekrarlar atılır, en çok iki düğme.
  const actions = Array.isArray(raw.actions)
    ? [...new Set(raw.actions.filter(isPushAction))]
        .filter((action) => taskId || !TASK_ACTIONS.includes(action))
        .slice(0, 2)
    : undefined;

  return {
    v: 1,
    kind: raw.kind,
    title: clip(title, TITLE_LIMIT),
    body: clip(text(raw.body), BODY_LIMIT),
    tag: text(raw.tag).slice(0, 64) || FALLBACK_PAYLOAD.tag,
    url: isAppPath(raw.url) ? raw.url : FALLBACK_PAYLOAD.url,
    ...(taskId ? { taskId } : {}),
    ...(actions && actions.length > 0 ? { actions } : {}),
    ...(raw.renotify === true ? { renotify: true as const } : {}),
  };
}

/** Görev kimliği isteyen eylem mi (Tamamla, Yarına ertele). */
export function isTaskAction(action: PushAction) {
  return TASK_ACTIONS.includes(action);
}
