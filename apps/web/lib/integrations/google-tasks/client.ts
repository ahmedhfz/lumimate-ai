import { GoogleCalendarError, isGoogleCalendarError, readGoogleErrorReasons } from "../google-calendar/errors.ts";
import { normalizeWriteText, toPlainText } from "../google-calendar/sanitize.ts";
import type { GoogleCalendarAuth, GoogleCalendarRequestOptions } from "../google-calendar/types.ts";

/**
 * Google Tasks REST v1 istemcisi (düz fetch; kimlikten bağımsız). Takvim istemcisinin (`google-calendar/client.ts`)
 * desenini izler: her fonksiyon aynı Google hesabının `GoogleCalendarAuth`'unu alır (Görevler kapsamı
 * `https://www.googleapis.com/auth/tasks` İSTEĞE BAĞLIdır); 401'de işlem başına bir kez `refreshAccessToken()` çağrılıp
 * istek tekrarlanır (yine 401 → `reauth`); 429 ve hız sınırı 403'ü `Retry-After` ile (en çok 2 sn) bir kez beklenir;
 * 5xx ve ağ hatası yalnız idempotent isteklerde bir kez tekrarlanır. Her istekte 8 sn zaman aşımı. Ham Google yanıtı ve
 * mesajı dışarı verilmez; dönen tipler aşağıdaki dar, normalize biçimdir (metin düz, kontrol karakterleri atılmış).
 *
 * Takvimden KASITLI fark: kapsam yetersiz 403 (`insufficientPermissions`) `no_permission` olur, `reauth` DEĞİL. Görevler
 * izni verilmemiş hesapta takvim çalışmaya devam eder; bu hata hesabın bağlantısını "yenilenmeli" saymaz. Kimlik
 * katmanının kendi `reauth`'u (token yenilenemedi, hesap needs_reauth) gerçek bağlantı sorunudur ve `reauth` kalır.
 *
 * Görev ekleme (POST) idempotent değildir ve Tasks API istemci kimliği kabul etmez: 5xx/ağ hatasında yeniden denenmez;
 * sonucu belirsiz kalan ekleme (`uncertain: true`) çağırana bildirilir (görev oluşmuş olabilir).
 */

export const GOOGLE_TASKS_API_BASE = "https://tasks.googleapis.com/tasks/v1";
export const TASKS_REQUEST_TIMEOUT_MS = 8000;
/** Yazma sınırları (Google'ın kendi sınırları daha geniş: başlık 1024, not 8192). */
export const TASK_WRITE_LIMITS = { title: 200, notes: 2000 } as const;
export const MAX_TASK_LISTS = 100;
export const MAX_TASKS_PER_LIST = 200;

const NORMALIZED_TEXT_LIMITS = { title: 500, notes: 2000, listTitle: 100 } as const;
const PAGE_SIZE = 100;
const MAX_PAGES = 2;
const MAX_RETRY_AFTER_MS = 2000;
const DEFAULT_RATE_RETRY_MS = 1000;
const SERVER_RETRY_DELAY_MS = 300;
const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

export type GoogleTasksErrorCode =
  | "no_permission"
  | "reauth"
  | "not_found"
  | "forbidden"
  | "rate_limited"
  | "unavailable"
  | "invalid";

const MESSAGES: Record<GoogleTasksErrorCode, string> = {
  no_permission: "Bu Google hesabında Google Görevler izni yok.",
  reauth: "Google bağlantısının yenilenmesi gerekiyor.",
  forbidden: "Bu görev listesinde yetkin yok.",
  not_found: "Görev listesi ya da görev bulunamadı.",
  rate_limited: "Google Görevler şu an çok fazla istek aldı; biraz sonra yeniden dene.",
  unavailable: "Google Görevler'e şu an ulaşılamıyor.",
  invalid: "Görev isteği geçersiz.",
};

/** İstemcinin tek hata tipi. `message` bizim Türkçe metnimizdir; `reason` yalnız Google'ın makine-okur nedeni. */
export class GoogleTasksError extends Error {
  readonly code: GoogleTasksErrorCode;
  readonly status?: number;
  readonly reason?: string;
  /** Yazma isteği (POST) ağ/zaman aşımı yüzünden yanıtsız kaldı: Google'da uygulanmış olabilir. */
  readonly uncertain: boolean;

  constructor(
    code: GoogleTasksErrorCode,
    message?: string,
    details: { status?: number; reason?: string; uncertain?: boolean; cause?: unknown } = {},
  ) {
    super(message ?? MESSAGES[code], details.cause === undefined ? undefined : { cause: details.cause });
    this.name = "GoogleTasksError";
    this.code = code;
    if (details.status !== undefined) this.status = details.status;
    if (details.reason !== undefined) this.reason = details.reason;
    this.uncertain = details.uncertain === true;
  }
}

export function isGoogleTasksError(value: unknown): value is GoogleTasksError {
  return value instanceof GoogleTasksError;
}

export type TaskList = { id: string; title: string };

export type GoogleTask = {
  id: string;
  listId: string;
  /** Düz metin; başlıksızsa boş dize. */
  title: string;
  /** Düz metin, çok satırlı. */
  notes?: string;
  status: "needsAction" | "completed";
  /** Bitiş günü `YYYY-MM-DD` (Tasks API yalnız tarihi saklar; saat yok sayılır). */
  due?: string;
  /** Tamamlanma anı (ISO), yalnız tamamlanmışta. */
  completedAt?: string;
  /** Alt görevse üst görevin kimliği. */
  parent?: string;
  etag?: string;
  updated?: string;
};

export type ListTasksInput = {
  listId: string;
  /** Tamamlanmışlar da gelsin (Google'ın kendi arayüzünde tamamlananlar "gizli" sayılır; onlar da gelir). */
  includeCompleted?: boolean;
  /** Bitiş günü bu günden önce olmayanlar (`YYYY-MM-DD`, dahil). Bitiş günü olmayan görevler bu filtreyle gelmez. */
  dueFrom?: string;
  /** Bitiş günü bu günden sonra olmayanlar (`YYYY-MM-DD`, dahil). */
  dueTo?: string;
};

type QueryValue = string | number | boolean | undefined;

type RequestSpec = {
  method: "GET" | "POST" | "PATCH" | "DELETE";
  path: string;
  query?: Record<string, QueryValue>;
  body?: unknown;
  /** 5xx ve ağ hatasında bir kez tekrar: yalnız idempotent isteklerde. */
  retryOnServerError: boolean;
};

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function buildUrl(path: string, query: Record<string, QueryValue> = {}): string {
  const url = new URL(`${GOOGLE_TASKS_API_BASE}${path}`);
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }
  return url.toString();
}

function parseRetryAfter(header: string | null): number {
  if (!header) return DEFAULT_RATE_RETRY_MS;
  const seconds = Number(header);
  let ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - Date.now();
  if (!Number.isFinite(ms)) ms = DEFAULT_RATE_RETRY_MS;
  return Math.min(Math.max(ms, 0), MAX_RETRY_AFTER_MS);
}

async function readBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** Kimlik katmanının hatası (`GoogleCalendarError`) bu istemcinin hatasına: `reauth` gerçek bağlantı sorunudur. */
async function callAuth(read: () => Promise<string>): Promise<string> {
  let token: unknown;
  try {
    token = await read();
  } catch (error) {
    if (isGoogleCalendarError(error)) {
      throw new GoogleTasksError(error.code === "reauth" ? "reauth" : "unavailable", undefined, { cause: error });
    }
    throw new GoogleTasksError("unavailable", "Google erişim bilgisi alınamadı.", { cause: error });
  }
  if (typeof token !== "string" || token.length === 0) throw new GoogleTasksError("reauth");
  return token;
}

/** İşlem başına ortak kimlik: paralel istekler aynı belirteci paylaşır, 401'de tek yenileme yapılır. */
function shareAuth(auth: GoogleCalendarAuth): GoogleCalendarAuth {
  if (!auth || typeof auth.getAccessToken !== "function" || typeof auth.refreshAccessToken !== "function") {
    throw new GoogleTasksError("reauth", "Google bağlantısı yok.");
  }
  let current: Promise<string> | null = null;
  let refreshing: Promise<string> | null = null;
  return {
    getAccessToken() {
      current ??= callAuth(() => auth.getAccessToken());
      return current;
    },
    refreshAccessToken() {
      if (!refreshing) {
        refreshing = callAuth(() => auth.refreshAccessToken());
        current = refreshing;
      }
      return refreshing;
    },
  };
}

const RATE_LIMIT_REASONS = new Set(["rateLimitExceeded", "userRateLimitExceeded"]);
const QUOTA_REASONS = new Set(["quotaExceeded", "dailyLimitExceeded"]);
const SCOPE_REASONS = new Set(["insufficientPermissions", "ACCESS_TOKEN_SCOPE_INSUFFICIENT"]);
/** Google Cloud projesinde Tasks API etkin değil (yapılandırma): kullanıcının izniyle ilgisi yok. */
const SERVICE_DISABLED_REASONS = new Set(["accessNotConfigured", "SERVICE_DISABLED"]);

type Decision =
  | { kind: "auth" }
  | { kind: "rate_limit" }
  | { kind: "server" }
  | { kind: "final"; code: GoogleTasksErrorCode; reason?: string };

function googleErrorMessage(body: unknown): string {
  const error = isRecord(body) ? body.error : undefined;
  return isRecord(error) && typeof error.message === "string" ? error.message : "";
}

/** HTTP durumu + hata gövdesi → karar. Takvimdeki `classifyGoogleError`'dan tek farkı kapsam 403'ünün `no_permission` olması. */
export function classifyTasksError(status: number, body: unknown): Decision {
  const reasons = readGoogleErrorReasons(body);
  const reason = reasons[0];
  if (status === 401) return { kind: "auth" };
  if (status === 429) return { kind: "rate_limit" };
  if (status === 403) {
    if (reasons.some((item) => RATE_LIMIT_REASONS.has(item))) return { kind: "rate_limit" };
    if (reasons.some((item) => SCOPE_REASONS.has(item)) || /insufficient authentication scopes/i.test(googleErrorMessage(body))) {
      return { kind: "final", code: "no_permission", reason };
    }
    if (reasons.some((item) => SERVICE_DISABLED_REASONS.has(item))) return { kind: "final", code: "unavailable", reason };
    if (reasons.some((item) => QUOTA_REASONS.has(item))) return { kind: "final", code: "rate_limited", reason };
    return { kind: "final", code: "forbidden", reason };
  }
  if (status === 404 || status === 410) return { kind: "final", code: "not_found", reason };
  if (status === 400) return { kind: "final", code: "invalid", reason };
  if (status >= 500) return { kind: "server" };
  return { kind: "final", code: "unavailable", reason };
}

function isTimeoutError(error: unknown, timeoutSignal: AbortSignal): boolean {
  if (timeoutSignal.aborted) return true;
  return error instanceof Error && error.name === "TimeoutError";
}

async function tasksRequest(
  auth: GoogleCalendarAuth,
  spec: RequestSpec,
  options: GoogleCalendarRequestOptions,
): Promise<{ status: number; body: unknown }> {
  const doFetch = options.fetch ?? globalThis.fetch;
  const sleep = options.sleep ?? defaultSleep;
  const timeoutMs = options.timeoutMs ?? TASKS_REQUEST_TIMEOUT_MS;
  const url = buildUrl(spec.path, spec.query);
  let token = await auth.getAccessToken();
  let refreshed = false;
  let rateRetried = false;
  let serverRetried = false;
  const writes = spec.method === "POST";

  for (;;) {
    if (options.signal?.aborted) throw options.signal.reason;
    const headers: Record<string, string> = { Authorization: `Bearer ${token}`, Accept: "application/json" };
    if (spec.body !== undefined) headers["Content-Type"] = "application/json";
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    const signal = options.signal ? AbortSignal.any([timeoutSignal, options.signal]) : timeoutSignal;

    let response: Response;
    let body: unknown;
    try {
      response = await doFetch(url, {
        method: spec.method,
        headers,
        body: spec.body === undefined ? undefined : JSON.stringify(spec.body),
        signal,
      });
      body = await readBody(response);
    } catch (error) {
      if (options.signal?.aborted) throw options.signal.reason;
      if (isTimeoutError(error, timeoutSignal)) {
        throw new GoogleTasksError("unavailable", "Google Görevler zamanında yanıt vermedi.", { uncertain: writes, cause: error });
      }
      if (spec.retryOnServerError && !serverRetried) {
        serverRetried = true;
        await sleep(SERVER_RETRY_DELAY_MS);
        continue;
      }
      throw new GoogleTasksError("unavailable", undefined, { uncertain: writes, cause: error });
    }

    const status = response.status;
    if (status >= 200 && status < 300) {
      if (body === undefined) {
        throw new GoogleTasksError("unavailable", "Google Görevler yanıtı okunamadı.", { status, uncertain: writes });
      }
      return { status, body };
    }

    const decision = classifyTasksError(status, body);
    const reason = readGoogleErrorReasons(body)[0];
    if (decision.kind === "auth") {
      if (!refreshed) {
        refreshed = true;
        token = await auth.refreshAccessToken();
        continue;
      }
      throw new GoogleTasksError("reauth", undefined, { status, reason });
    }
    if (decision.kind === "rate_limit") {
      if (!rateRetried) {
        rateRetried = true;
        await sleep(parseRetryAfter(response.headers.get("retry-after")));
        continue;
      }
      throw new GoogleTasksError("rate_limited", undefined, { status, reason });
    }
    if (decision.kind === "server") {
      if (spec.retryOnServerError && !serverRetried) {
        serverRetried = true;
        await sleep(SERVER_RETRY_DELAY_MS);
        continue;
      }
      // 5xx: ekleme Google'da yapılmış olabilir (yanıt kaybolmuş); belirsiz sayılır.
      throw new GoogleTasksError("unavailable", undefined, { status, reason, uncertain: writes });
    }
    throw new GoogleTasksError(decision.code, undefined, { status, reason: decision.reason });
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Doğrulama ve normalizasyon

function assertId(value: unknown, label: string): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 1024 || /[\u0000-\u001F\u007F\s]/.test(value)) {
    throw new GoogleTasksError("invalid", `${label} geçersiz.`);
  }
  return value;
}

function assertDateKey(value: unknown, label: string): string {
  if (typeof value !== "string" || !DATE_KEY.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00.000Z`))) {
    throw new GoogleTasksError("invalid", `${label} YYYY-MM-DD olmalı.`);
  }
  return value;
}

/** Yazılacak metin: takvimle aynı kural (kontrol/görünmez karakter atılır, kırpılmaz; sınırı aşan metin hata). */
function writeText(value: unknown, options: { label: string; maxLength: number; multiline?: boolean; required?: boolean }) {
  try {
    return normalizeWriteText(value, options);
  } catch (error) {
    if (error instanceof GoogleCalendarError) throw new GoogleTasksError("invalid", error.message);
    throw error;
  }
}

/** Tasks API `due` (RFC 3339, yalnız tarih kısmı anlamlı) → `YYYY-MM-DD`. */
function dueDate(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const date = value.slice(0, 10);
  return DATE_KEY.test(date) ? date : undefined;
}

function normalizeTaskList(raw: unknown): TaskList | null {
  if (!isRecord(raw) || typeof raw.id !== "string" || raw.id.length === 0) return null;
  return { id: raw.id, title: toPlainText(raw.title, { maxLength: NORMALIZED_TEXT_LIMITS.listTitle }) };
}

function normalizeTask(raw: unknown, listId: string): GoogleTask | null {
  if (!isRecord(raw) || typeof raw.id !== "string" || raw.id.length === 0) return null;
  if (raw.deleted === true) return null;
  const task: GoogleTask = {
    id: raw.id,
    listId,
    title: toPlainText(raw.title, { maxLength: NORMALIZED_TEXT_LIMITS.title }),
    status: raw.status === "completed" ? "completed" : "needsAction",
  };
  const notes = toPlainText(raw.notes, { multiline: true, maxLength: NORMALIZED_TEXT_LIMITS.notes });
  if (notes) task.notes = notes;
  const due = dueDate(raw.due);
  if (due) task.due = due;
  if (task.status === "completed" && typeof raw.completed === "string") task.completedAt = raw.completed;
  if (typeof raw.parent === "string" && raw.parent) task.parent = raw.parent;
  if (typeof raw.etag === "string" && raw.etag) task.etag = raw.etag;
  if (typeof raw.updated === "string" && raw.updated) task.updated = raw.updated;
  return task;
}

const listPath = (listId: string) => `/lists/${encodeURIComponent(listId)}/tasks`;
const taskPath = (listId: string, taskId: string) => `${listPath(listId)}/${encodeURIComponent(taskId)}`;

// ---------------------------------------------------------------------------------------------------------------
// Görev listeleri

/** Kullanıcının görev listeleri (en çok 100), Google'ın sırasıyla. */
export async function listTaskLists(auth: GoogleCalendarAuth, options: GoogleCalendarRequestOptions = {}): Promise<TaskList[]> {
  const shared = shareAuth(auth);
  const lists: TaskList[] = [];
  let pageToken: string | undefined;
  let pages = 0;
  do {
    const { body } = await tasksRequest(
      shared,
      { method: "GET", path: "/users/@me/lists", query: { maxResults: PAGE_SIZE, pageToken }, retryOnServerError: true },
      options,
    );
    pages += 1;
    const page = isRecord(body) ? body : {};
    for (const item of Array.isArray(page.items) ? page.items : []) {
      const list = normalizeTaskList(item);
      if (list && !lists.some((existing) => existing.id === list.id)) lists.push(list);
      if (lists.length >= MAX_TASK_LISTS) break;
    }
    pageToken = typeof page.nextPageToken === "string" && page.nextPageToken ? page.nextPageToken : undefined;
  } while (pageToken && pages < MAX_PAGES && lists.length < MAX_TASK_LISTS);
  return lists;
}

/** Tek liste; `listId` verilmezse hesabın varsayılan listesi (`@default`; gerçek kimliğiyle döner). Yoksa `not_found`. */
export async function getTaskList(
  auth: GoogleCalendarAuth,
  input: { listId?: string } = {},
  options: GoogleCalendarRequestOptions = {},
): Promise<TaskList> {
  const listId = input.listId === undefined ? "@default" : assertId(input.listId, "Liste kimliği");
  const { body } = await tasksRequest(
    shareAuth(auth),
    { method: "GET", path: `/users/@me/lists/${encodeURIComponent(listId)}`, retryOnServerError: true },
    options,
  );
  const list = normalizeTaskList(body);
  if (!list) throw new GoogleTasksError("unavailable", "Görev listesi okunamadı.");
  return list;
}

// ---------------------------------------------------------------------------------------------------------------
// Görevler

/** Listedeki görevler (silinmişler hariç; en çok 200). `truncated`: okunmamış sayfa kaldı. */
export async function listTasks(
  auth: GoogleCalendarAuth,
  input: ListTasksInput,
  options: GoogleCalendarRequestOptions = {},
): Promise<{ tasks: GoogleTask[]; truncated: boolean }> {
  if (!isRecord(input)) throw new GoogleTasksError("invalid", "Görev sorgusu eksik.");
  const listId = assertId(input.listId, "Liste kimliği");
  const dueFrom = input.dueFrom === undefined ? undefined : assertDateKey(input.dueFrom, "Başlangıç günü");
  const dueTo = input.dueTo === undefined ? undefined : assertDateKey(input.dueTo, "Bitiş günü");
  if (dueFrom && dueTo && dueFrom > dueTo) throw new GoogleTasksError("invalid", "Bitiş günü başlangıçtan önce olamaz.");
  const includeCompleted = input.includeCompleted === true;
  const shared = shareAuth(auth);

  const tasks: GoogleTask[] = [];
  let pageToken: string | undefined;
  let pages = 0;
  do {
    const { body } = await tasksRequest(
      shared,
      {
        method: "GET",
        path: listPath(listId),
        query: {
          maxResults: PAGE_SIZE,
          showCompleted: includeCompleted,
          showHidden: includeCompleted,
          showDeleted: false,
          // `dueMax` hariçtir: son günün tamamı için ertesi günün başı.
          dueMin: dueFrom ? `${dueFrom}T00:00:00.000Z` : undefined,
          dueMax: dueTo ? nextDayStart(dueTo) : undefined,
          pageToken,
        },
        retryOnServerError: true,
      },
      options,
    );
    pages += 1;
    const page = isRecord(body) ? body : {};
    for (const item of Array.isArray(page.items) ? page.items : []) {
      const task = normalizeTask(item, listId);
      if (task && (includeCompleted || task.status !== "completed")) tasks.push(task);
      if (tasks.length >= MAX_TASKS_PER_LIST) break;
    }
    pageToken = typeof page.nextPageToken === "string" && page.nextPageToken ? page.nextPageToken : undefined;
  } while (pageToken && pages < MAX_PAGES && tasks.length < MAX_TASKS_PER_LIST);
  return { tasks, truncated: Boolean(pageToken) || tasks.length >= MAX_TASKS_PER_LIST };
}

function nextDayStart(date: string): string {
  const next = new Date(`${date}T00:00:00.000Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString();
}

/** Tek görev; silinmiş ya da yoksa null. */
export async function getTask(
  auth: GoogleCalendarAuth,
  input: { listId: string; taskId: string },
  options: GoogleCalendarRequestOptions = {},
): Promise<GoogleTask | null> {
  const listId = assertId(input?.listId, "Liste kimliği");
  const taskId = assertId(input?.taskId, "Görev kimliği");
  try {
    const { body } = await tasksRequest(
      shareAuth(auth),
      { method: "GET", path: taskPath(listId, taskId), retryOnServerError: true },
      options,
    );
    return normalizeTask(body, listId);
  } catch (error) {
    if (isGoogleTasksError(error) && error.code === "not_found" && (error.status === 404 || error.status === 410)) return null;
    throw error;
  }
}

/**
 * Yeni görev (listenin başına). Başlık zorunlu; not ve bitiş günü isteğe bağlı (Tasks API yalnız tarihi saklar). 5xx ve
 * ağ hatasında yeniden denenmez; yanıtsız kalırsa `GoogleTasksError.uncertain` (görev oluşmuş olabilir).
 */
export async function insertTask(
  auth: GoogleCalendarAuth,
  input: { listId: string; title: string; notes?: string; due?: string },
  options: GoogleCalendarRequestOptions = {},
): Promise<GoogleTask> {
  if (!isRecord(input)) throw new GoogleTasksError("invalid", "Görev bilgisi eksik.");
  const listId = assertId(input.listId, "Liste kimliği");
  const title = writeText(input.title, { label: "Başlık", maxLength: TASK_WRITE_LIMITS.title, required: true });
  const notes = writeText(input.notes, { label: "Not", maxLength: TASK_WRITE_LIMITS.notes, multiline: true });
  const due = input.due === undefined ? undefined : assertDateKey(input.due, "Bitiş günü");
  const body: Record<string, unknown> = { title, status: "needsAction" };
  if (notes) body.notes = notes;
  if (due) body.due = `${due}T00:00:00.000Z`;

  const { body: created } = await tasksRequest(
    shareAuth(auth),
    { method: "POST", path: listPath(listId), body, retryOnServerError: false },
    options,
  );
  const task = normalizeTask(created, listId);
  if (!task) throw new GoogleTasksError("unavailable", "Eklenen görev okunamadı.");
  return task;
}

/**
 * Görevi tamamlandı (`completed`) ya da yeniden yapılacak (`needsAction`) yapar. Yeniden açarken tamamlanma anı da
 * silinir (`completed: null`). Aynı değeri yeniden yazmak zararsızdır: 5xx'te bir kez tekrarlanır.
 */
export async function setTaskStatus(
  auth: GoogleCalendarAuth,
  input: { listId: string; taskId: string; status: "needsAction" | "completed" },
  options: GoogleCalendarRequestOptions = {},
): Promise<GoogleTask> {
  const listId = assertId(input?.listId, "Liste kimliği");
  const taskId = assertId(input?.taskId, "Görev kimliği");
  if (input.status !== "needsAction" && input.status !== "completed") throw new GoogleTasksError("invalid", "Durum geçersiz.");
  const body = input.status === "completed" ? { status: "completed" } : { status: "needsAction", completed: null };
  const { body: updated } = await tasksRequest(
    shareAuth(auth),
    { method: "PATCH", path: taskPath(listId, taskId), body, retryOnServerError: true },
    options,
  );
  const task = normalizeTask(updated, listId);
  if (!task) throw new GoogleTasksError("unavailable", "Güncellenen görev okunamadı.");
  return task;
}

/** Görevi siler; zaten yoksa başarı (`alreadyDeleted: true`). */
export async function deleteTask(
  auth: GoogleCalendarAuth,
  input: { listId: string; taskId: string },
  options: GoogleCalendarRequestOptions = {},
): Promise<{ alreadyDeleted: boolean }> {
  const listId = assertId(input?.listId, "Liste kimliği");
  const taskId = assertId(input?.taskId, "Görev kimliği");
  try {
    await tasksRequest(shareAuth(auth), { method: "DELETE", path: taskPath(listId, taskId), retryOnServerError: true }, options);
    return { alreadyDeleted: false };
  } catch (error) {
    if (isGoogleTasksError(error) && error.code === "not_found") return { alreadyDeleted: true };
    throw error;
  }
}
