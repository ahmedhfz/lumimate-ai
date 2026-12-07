import {
  classifyGoogleError,
  GoogleCalendarError,
  invalidInput,
  isGoogleCalendarError,
  readGoogleErrorReasons,
  type GoogleCalendarErrorCode,
} from "./errors.ts";
import { buildRecurrence } from "./recurrence.ts";
import { normalizeWriteText, toPlainText } from "./sanitize.ts";
import {
  CALENDAR_TIME_ZONE,
  computeFreeSlots,
  eventIntervalMs,
  fromGoogleEventTimes,
  resolveDateRange,
  resolveFreeSlotOptions,
  resolveTiming,
  type ResolvedDateRange,
} from "./time.ts";
import type {
  AccountDisplayCalendar,
  AccountDisplayEvent,
  CalendarAccess,
  CalendarEvent,
  CalendarEventChanges,
  CalendarResponseStatus,
  CalendarSummary,
  DeleteEventResult,
  DisplayCalendar,
  DisplayEvent,
  DisplayEventsResult,
  FailedCalendar,
  FreeSlotsOptions,
  FreeSlotsResult,
  GoogleCalendarAuth,
  GoogleCalendarRequestOptions,
  InsertEventResult,
  ListEventsInput,
  ListEventsResult,
  NewCalendarEvent,
  PatchEventResult,
} from "./types.ts";

/**
 * Google Calendar REST v3 istemcisi (düz fetch; kimlikten bağımsız). Her fonksiyon `GoogleCalendarAuth` alır:
 * 401'de işlem başına bir kez `refreshAccessToken()` çağrılır, istek tekrarlanır; yine 401 → `reauth`.
 * Her istekte 8 sn zaman aşımı. Bütün yazmalar `sendUpdates=none` ile gider ve davetli eklenmez.
 * Ham Google yanıtı dışarı verilmez; dönen tipler `types.ts`'teki dar, normalize biçimdir.
 */

export const GOOGLE_CALENDAR_API_BASE = "https://www.googleapis.com/calendar/v3";
export const REQUEST_TIMEOUT_MS = 8000;
export const MAX_CALENDAR_LIST = 250;
export const MAX_CALENDARS_PER_QUERY = 10;
export const MAX_EVENTS_RESULT = 50;
export const LUMIMATE_PROPERTY_KEY = "lumimate";
export const WRITE_TEXT_LIMITS = { title: 200, location: 300, notes: 2000, description: 8000, query: 200 } as const;

const NORMALIZED_TEXT_LIMITS = { title: 500, location: 500, notes: 2000, calendarName: 100 } as const;
const LIST_PAGE_SIZE = 100;
const LIST_MAX_PAGES = 2;
const FREE_SLOT_PAGE_SIZE = 250;
const FREE_SLOT_MAX_PAGES = 2;
const CALENDAR_LIST_MAX_PAGES = 5;
const MAX_RETRY_AFTER_MS = 2000;
const DEFAULT_RATE_RETRY_MS = 1000;
const SERVER_RETRY_DELAY_MS = 300;
const EVENT_ID_PATTERN = /^[0-9a-v]{5,1024}$/;

type QueryValue = string | number | boolean | undefined;

type RequestSpec = {
  method: "GET" | "POST" | "PATCH" | "DELETE";
  path: string;
  query?: Record<string, QueryValue>;
  body?: unknown;
  ifMatch?: string;
  /** 5xx ve ağ hatasında bir kez tekrar: yalnız idempotent isteklerde. */
  retryOnServerError: boolean;
};

type GoogleEventRaw = {
  id?: unknown;
  etag?: unknown;
  status?: unknown;
  summary?: unknown;
  description?: unknown;
  location?: unknown;
  start?: unknown;
  end?: unknown;
  recurrence?: unknown;
  recurringEventId?: unknown;
  transparency?: unknown;
  eventType?: unknown;
  attendees?: unknown;
  organizer?: unknown;
  guestsCanModify?: unknown;
  locked?: unknown;
  htmlLink?: unknown;
  extendedProperties?: unknown;
};

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function encodeSegment(value: string): string {
  return encodeURIComponent(value);
}

function buildUrl(path: string, query: Record<string, QueryValue> = {}): string {
  const url = new URL(`${GOOGLE_CALENDAR_API_BASE}${path}`);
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

/** Gövdeyi JSON olarak okur; boş gövde → null, okunamayan → undefined. */
async function readBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

async function callAuth(read: () => Promise<string>): Promise<string> {
  let token: unknown;
  try {
    token = await read();
  } catch (error) {
    if (isGoogleCalendarError(error)) throw error;
    throw new GoogleCalendarError("unavailable", "Google Takvim erişim bilgisi alınamadı.", { cause: error });
  }
  if (typeof token !== "string" || token.length === 0) throw new GoogleCalendarError("reauth");
  return token;
}

/**
 * İşlem başına ortak kimlik: paralel istekler (çok takvimli okuma) aynı belirteci paylaşır ve 401 aldıklarında
 * tek bir yenileme yapılır; yenilenmiş belirteç sonraki 401'lerde yeniden kullanılır.
 */
function shareAuth(auth: GoogleCalendarAuth): GoogleCalendarAuth {
  if (!auth || typeof auth.getAccessToken !== "function" || typeof auth.refreshAccessToken !== "function") {
    throw new GoogleCalendarError("reauth", "Google Takvim bağlantısı yok.");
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

function isTimeoutError(error: unknown, timeoutSignal: AbortSignal): boolean {
  if (timeoutSignal.aborted) return true;
  return error instanceof Error && error.name === "TimeoutError";
}

async function googleRequest(
  auth: GoogleCalendarAuth,
  spec: RequestSpec,
  options: GoogleCalendarRequestOptions,
): Promise<{ status: number; body: unknown }> {
  const doFetch = options.fetch ?? globalThis.fetch;
  const sleep = options.sleep ?? defaultSleep;
  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
  const url = buildUrl(spec.path, spec.query);
  let token = await auth.getAccessToken();
  let refreshed = false;
  let rateRetried = false;
  let serverRetried = false;

  for (;;) {
    if (options.signal?.aborted) throw options.signal.reason;
    const headers: Record<string, string> = { Authorization: `Bearer ${token}`, Accept: "application/json" };
    if (spec.body !== undefined) headers["Content-Type"] = "application/json";
    if (spec.ifMatch) headers["If-Match"] = spec.ifMatch;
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
        throw new GoogleCalendarError("unavailable", "Google Takvim zamanında yanıt vermedi.", { cause: error });
      }
      if (spec.retryOnServerError && !serverRetried) {
        serverRetried = true;
        await sleep(SERVER_RETRY_DELAY_MS);
        continue;
      }
      throw new GoogleCalendarError("unavailable", undefined, { cause: error });
    }

    const status = response.status;
    if (status >= 200 && status < 300) {
      if (body === undefined) throw new GoogleCalendarError("unavailable", "Google Takvim yanıtı okunamadı.", { status });
      return { status, body };
    }

    const decision = classifyGoogleError(status, body);
    const reason = readGoogleErrorReasons(body)[0];
    if (decision.kind === "auth") {
      if (!refreshed) {
        refreshed = true;
        token = await auth.refreshAccessToken();
        continue;
      }
      throw new GoogleCalendarError("reauth", undefined, { status, reason });
    }
    if (decision.kind === "rate_limit") {
      if (!rateRetried) {
        rateRetried = true;
        await sleep(parseRetryAfter(response.headers.get("retry-after")));
        continue;
      }
      throw new GoogleCalendarError("rate_limited", undefined, { status, reason });
    }
    if (decision.kind === "server") {
      if (spec.retryOnServerError && !serverRetried) {
        serverRetried = true;
        await sleep(SERVER_RETRY_DELAY_MS);
        continue;
      }
      throw new GoogleCalendarError("unavailable", undefined, { status, reason });
    }
    throw new GoogleCalendarError(decision.code, undefined, { status, reason: decision.reason });
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Doğrulama yardımcıları

function assertId(value: unknown, label: string): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 1024 || /[\u0000-\u001F\u007F\s]/.test(value)) {
    throw invalidInput(`${label} geçersiz.`);
  }
  return value;
}

function assertEtag(value: unknown): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 256 || /[\u0000-\u001F\u007F]/.test(value)) {
    throw invalidInput("Etkinlik sürümü (etag) gerekli.");
  }
  return value;
}

/** UUID → Google etkinlik kimliği (tiresiz küçük harf hex; base32hex alfabesinin alt kümesi). */
export function clientEventIdFromUuid(uuid: string): string {
  const id = String(uuid).replace(/-/g, "").toLowerCase();
  if (!EVENT_ID_PATTERN.test(id)) throw invalidInput("İstemci etkinlik kimliği geçersiz.");
  return id;
}

export function isValidClientEventId(value: unknown): value is string {
  return typeof value === "string" && EVENT_ID_PATTERN.test(value);
}

// ---------------------------------------------------------------------------------------------------------------
// Normalizasyon

function mapAccess(role: unknown): CalendarAccess {
  switch (role) {
    case "owner":
      return "owner";
    case "writer":
    case "writerWithoutPrivateAccess":
      return "writer";
    case "freeBusyReader":
      return "freeBusyReader";
    default:
      return "reader";
  }
}

function canWrite(access: CalendarAccess): boolean {
  return access === "owner" || access === "writer";
}

function normalizeCalendar(raw: unknown): CalendarSummary | null {
  if (!isRecord(raw) || typeof raw.id !== "string" || raw.id.length === 0) return null;
  if (raw.deleted === true) return null;
  const name =
    toPlainText(raw.summaryOverride, { maxLength: NORMALIZED_TEXT_LIMITS.calendarName }) ||
    toPlainText(raw.summary, { maxLength: NORMALIZED_TEXT_LIMITS.calendarName }) ||
    "Takvim";
  const calendar: CalendarSummary = {
    id: raw.id,
    name,
    primary: raw.primary === true,
    access: mapAccess(raw.accessRole),
    selected: raw.selected === true,
  };
  if (typeof raw.timeZone === "string" && raw.timeZone) calendar.timeZone = raw.timeZone;
  return calendar;
}

const RESPONSE_STATUSES = new Set<CalendarResponseStatus>(["needsAction", "declined", "tentative", "accepted"]);

/**
 * Ham Google etkinliği → dar etkinlik. İptal edilmiş ya da zamanı okunamayan etkinlik → null.
 * `access` null ise takvim yetkisi bilinmiyordur; `canEdit` yalnız etkinlik düzeyinden hesaplanır (Google yine
 * yetkiyi kendisi denetler, 403 → forbidden).
 */
function normalizeEvent(raw: unknown, calendarId: string, access: CalendarAccess | null): CalendarEvent | null {
  if (!isRecord(raw)) return null;
  const event = raw as GoogleEventRaw;
  if (typeof event.id !== "string" || event.id.length === 0) return null;
  if (event.status === "cancelled") return null;
  const times = fromGoogleEventTimes(event.start, event.end);
  if (!times) return null;

  const attendees = Array.isArray(event.attendees) ? event.attendees.filter(isRecord) : [];
  const selfAttendee = attendees.find((attendee) => attendee.self === true);
  const response = selfAttendee?.responseStatus;
  const myResponse = RESPONSE_STATUSES.has(response as CalendarResponseStatus) ? (response as CalendarResponseStatus) : undefined;
  const otherAttendeeCount = attendees.filter((attendee) => attendee.self !== true && attendee.resource !== true).length;
  const organizer = isRecord(event.organizer) ? event.organizer : null;
  const isOrganizer = organizer ? organizer.self === true : attendees.length === 0;
  const calendarWritable = access === null ? true : canWrite(access);
  const canEdit = calendarWritable && event.locked !== true && (isOrganizer || event.guestsCanModify === true);
  const busy = event.transparency !== "transparent" && event.eventType !== "workingLocation" && myResponse !== "declined";
  const privateProps = isRecord(event.extendedProperties) && isRecord(event.extendedProperties.private)
    ? event.extendedProperties.private
    : null;

  const normalized: CalendarEvent = {
    id: event.id,
    calendarId,
    title: toPlainText(event.summary, { maxLength: NORMALIZED_TEXT_LIMITS.title }),
    start: times.start,
    end: times.end,
    allDay: times.allDay,
    recurring: typeof event.recurringEventId === "string" || Array.isArray(event.recurrence),
    busy,
    otherAttendeeCount,
    isOrganizer,
    canEdit,
    createdByLumiMate: privateProps?.[LUMIMATE_PROPERTY_KEY] === "1",
    etag: typeof event.etag === "string" ? event.etag : "",
  };
  const location = toPlainText(event.location, { maxLength: NORMALIZED_TEXT_LIMITS.location });
  if (location) normalized.location = location;
  const notes = toPlainText(event.description, { html: true, multiline: true, maxLength: NORMALIZED_TEXT_LIMITS.notes });
  if (notes) normalized.notes = notes;
  if (typeof event.recurringEventId === "string") normalized.recurringEventId = event.recurringEventId;
  if (myResponse) normalized.myResponse = myResponse;
  if (typeof event.htmlLink === "string" && event.htmlLink.startsWith("https://")) normalized.htmlLink = event.htmlLink;
  return normalized;
}

// ---------------------------------------------------------------------------------------------------------------
// Takvimler

/** Kullanıcının takvim listesi (gizli ve silinmişler hariç), birincil takvim başta; en fazla 250. */
export async function listCalendars(
  auth: GoogleCalendarAuth,
  options: GoogleCalendarRequestOptions = {},
): Promise<CalendarSummary[]> {
  return fetchCalendars(shareAuth(auth), options);
}

async function fetchCalendars(auth: GoogleCalendarAuth, options: GoogleCalendarRequestOptions): Promise<CalendarSummary[]> {
  const calendars: CalendarSummary[] = [];
  const seen = new Set<string>();
  let pageToken: string | undefined;
  let pages = 0;
  do {
    const { body } = await googleRequest(
      auth,
      {
        method: "GET",
        path: "/users/me/calendarList",
        query: { maxResults: MAX_CALENDAR_LIST, pageToken },
        retryOnServerError: true,
      },
      options,
    );
    pages += 1;
    const page = isRecord(body) ? body : {};
    for (const item of Array.isArray(page.items) ? page.items : []) {
      const calendar = normalizeCalendar(item);
      if (!calendar || seen.has(calendar.id)) continue;
      seen.add(calendar.id);
      calendars.push(calendar);
      if (calendars.length >= MAX_CALENDAR_LIST) break;
    }
    pageToken = typeof page.nextPageToken === "string" && page.nextPageToken ? page.nextPageToken : undefined;
  } while (pageToken && calendars.length < MAX_CALENDAR_LIST && pages < CALENDAR_LIST_MAX_PAGES);

  return calendars.sort((a, b) => Number(b.primary) - Number(a.primary));
}

async function fetchCalendarEntry(
  auth: GoogleCalendarAuth,
  calendarId: string,
  options: GoogleCalendarRequestOptions,
): Promise<CalendarSummary | null> {
  const { body } = await googleRequest(
    auth,
    { method: "GET", path: `/users/me/calendarList/${encodeSegment(calendarId)}`, retryOnServerError: true },
    options,
  );
  return normalizeCalendar(body);
}

// ---------------------------------------------------------------------------------------------------------------
// Etkinlik okuma

type CollectConfig = { pageSize: number; maxPages: number; perCalendarLimit: number; resultLimit: number };

type TimedEvent = { event: CalendarEvent; startMs: number; endMs: number };

function normalizeQuery(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  const query = normalizeWriteText(value, { label: "Arama metni", maxLength: WRITE_TEXT_LIMITS.query });
  return query ? query : undefined;
}

function normalizeCalendarIds(value: unknown): string[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) throw invalidInput("Takvim listesi dizi olmalı.");
  const ids = Array.from(new Set(value.map((id) => assertId(id, "Takvim kimliği"))));
  if (ids.length === 0) throw invalidInput("En az bir takvim seçilmeli.");
  if (ids.length > MAX_CALENDARS_PER_QUERY) throw invalidInput(`En fazla ${MAX_CALENDARS_PER_QUERY} takvim birlikte sorgulanabilir.`);
  return ids;
}

async function fetchCalendarEvents(
  auth: GoogleCalendarAuth,
  calendar: CalendarSummary,
  range: ResolvedDateRange,
  query: string | undefined,
  config: CollectConfig,
  options: GoogleCalendarRequestOptions,
): Promise<{ events: TimedEvent[]; hasMore: boolean }> {
  const events: TimedEvent[] = [];
  let pageToken: string | undefined;
  let pages = 0;
  do {
    const { body } = await googleRequest(
      auth,
      {
        method: "GET",
        path: `/calendars/${encodeSegment(calendar.id)}/events`,
        query: {
          singleEvents: true,
          orderBy: "startTime",
          timeZone: CALENDAR_TIME_ZONE,
          timeMin: range.timeMin,
          timeMax: range.timeMax,
          maxResults: config.pageSize,
          q: query,
          pageToken,
        },
        retryOnServerError: true,
      },
      options,
    );
    pages += 1;
    const page = isRecord(body) ? body : {};
    const access = typeof page.accessRole === "string" ? mapAccess(page.accessRole) : calendar.access;
    for (const item of Array.isArray(page.items) ? page.items : []) {
      const event = normalizeEvent(item, calendar.id, access);
      if (!event) continue;
      const interval = eventIntervalMs(event);
      events.push({ event, startMs: interval.startMs, endMs: interval.endMs });
    }
    pageToken = typeof page.nextPageToken === "string" && page.nextPageToken ? page.nextPageToken : undefined;
  } while (pageToken && pages < config.maxPages && events.length < config.perCalendarLimit);

  return { events, hasMore: Boolean(pageToken) };
}

function preferCopy(current: TimedEvent, candidate: TimedEvent): TimedEvent {
  const score = (item: TimedEvent) => (item.event.canEdit ? 2 : 0) + (item.event.isOrganizer ? 1 : 0);
  return score(candidate) > score(current) ? candidate : current;
}

async function collectEvents(
  auth: GoogleCalendarAuth,
  input: ListEventsInput,
  config: CollectConfig,
  options: GoogleCalendarRequestOptions,
): Promise<ListEventsResult> {
  if (!input || typeof input !== "object") throw invalidInput("Etkinlik sorgusu eksik.");
  const range = resolveDateRange(input.from, input.to);
  const query = normalizeQuery(input.query);
  const requestedIds = normalizeCalendarIds(input.calendarIds);

  const allCalendars = await fetchCalendars(auth, options);
  const failedCalendars: FailedCalendar[] = [];
  let targets: CalendarSummary[];
  if (requestedIds) {
    targets = [];
    for (const id of requestedIds) {
      const calendar = id === "primary" ? allCalendars.find((item) => item.primary) : allCalendars.find((item) => item.id === id);
      if (calendar && calendar.selected) {
        if (!targets.includes(calendar)) targets.push(calendar);
      } else {
        failedCalendars.push({ calendarId: id, code: "not_found" });
      }
    }
  } else {
    targets = allCalendars.filter((calendar) => calendar.selected);
  }
  const skippedCalendarCount = Math.max(0, targets.length - MAX_CALENDARS_PER_QUERY);
  targets = targets.slice(0, MAX_CALENDARS_PER_QUERY);

  const settled = await Promise.allSettled(
    targets.map((calendar) => fetchCalendarEvents(auth, calendar, range, query, config, options)),
  );

  const byId = new Map<string, TimedEvent>();
  let hasMore = false;
  let firstError: unknown;
  let failures = 0;
  settled.forEach((result, index) => {
    const calendar = targets[index];
    if (result.status === "rejected") {
      failures += 1;
      firstError ??= result.reason;
      failedCalendars.push({
        calendarId: calendar.id,
        name: calendar.name,
        code: isGoogleCalendarError(result.reason) ? result.reason.code : "unavailable",
      });
      return;
    }
    hasMore ||= result.value.hasMore;
    for (const item of result.value.events) {
      const existing = byId.get(item.event.id);
      byId.set(item.event.id, existing ? preferCopy(existing, item) : item);
    }
  });

  // Kimlik sorunu bütün takvimleri etkiler: kısmi sonuç yerine yeniden bağlanma istenir.
  const reauth = settled.find(
    (result) => result.status === "rejected" && isGoogleCalendarError(result.reason) && result.reason.code === "reauth",
  );
  if (reauth && reauth.status === "rejected") throw reauth.reason;
  if (targets.length > 0 && failures === targets.length) {
    throw isGoogleCalendarError(firstError) ? firstError : new GoogleCalendarError("unavailable", undefined, { cause: firstError });
  }

  const timed = Array.from(byId.values()).sort(
    (a, b) => a.startMs - b.startMs || a.endMs - b.endMs || a.event.title.localeCompare(b.event.title, "tr"),
  );
  const limited = timed.slice(0, config.resultLimit);
  return {
    events: limited.map((item) => item.event),
    truncated: hasMore || timed.length > limited.length,
    totalFound: timed.length,
    failedCalendars,
    calendars: targets,
    skippedCalendarCount,
  };
}

/**
 * Görünür (selected) takvimlerdeki etkinlikler; tekrarlayanlar tek tek örnek olarak (singleEvents=true).
 * En fazla 10 takvim paralel, takvim başına en fazla 2 sayfa, sonuç başlangıca göre sıralı ve en fazla 50.
 * Bir takvimin hatası diğerlerini durdurmaz (`failedCalendars`); hepsi başarısızsa ya da kimlik sorunu varsa hata.
 */
export async function listEvents(
  auth: GoogleCalendarAuth,
  input: ListEventsInput,
  options: GoogleCalendarRequestOptions = {},
): Promise<ListEventsResult> {
  return collectEvents(
    shareAuth(auth),
    input,
    { pageSize: LIST_PAGE_SIZE, maxPages: LIST_MAX_PAGES, perCalendarLimit: MAX_EVENTS_RESULT, resultLimit: MAX_EVENTS_RESULT },
    options,
  );
}

/**
 * Boş zaman arama: aralıktaki bütün etkinlikleri (50 tavanı olmadan; takvim başına en fazla 2×250) okuyup
 * `computeFreeSlots` uygular. `complete: false` ise bazı takvimler okunamadı ya da etkinlik çoktu; boş görünen
 * aralıklar dolu olabilir.
 */
export async function findFreeSlots(
  auth: GoogleCalendarAuth,
  input: FreeSlotsOptions & { calendarIds?: string[] },
  options: GoogleCalendarRequestOptions = {},
): Promise<FreeSlotsResult> {
  resolveFreeSlotOptions(input);
  const collected = await collectEvents(
    shareAuth(auth),
    { from: input.from, to: input.to, calendarIds: input.calendarIds },
    {
      pageSize: FREE_SLOT_PAGE_SIZE,
      maxPages: FREE_SLOT_MAX_PAGES,
      perCalendarLimit: FREE_SLOT_PAGE_SIZE * FREE_SLOT_MAX_PAGES,
      resultLimit: Number.POSITIVE_INFINITY,
    },
    options,
  );
  const computation = computeFreeSlots(collected.events, input);
  return {
    ...computation,
    complete: !collected.truncated && collected.failedCalendars.length === 0,
    failedCalendars: collected.failedCalendars,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Ekran okuması (Plan ve Bugün)

/**
 * Gösterilebilecek en çok takvim (bir hesabın seçimi). Ayarlar'daki seçim bütün hesaplarda TOPLAM en çok 10'dur
 * (`GOOGLE_CALENDAR_MAX_DISPLAY_CALENDARS_TOTAL`, veritabanı uygular); çok hesaplı okuma da bu yüzden en çok 10 takvim okur.
 */
export const MAX_DISPLAY_CALENDARS = 10;
/** Plan'ın okuduğu aralık en çok 48 gün (ayın 6 haftalık ızgarası + "dünden kalanlar"); pay bırakılır. */
export const MAX_DISPLAY_RANGE_DAYS = 62;
/** Cevaptaki en çok etkinlik (çok hesaplı okumada bütün hesaplarda toplam); aşılırsa `truncated`. */
export const MAX_DISPLAY_EVENTS = 1500;
const DISPLAY_PAGE_SIZE = 250;
const DISPLAY_MAX_PAGES = 4;
const DISPLAY_TEXT_LIMITS = { title: 300, location: 300 } as const;
/**
 * Kısmi yanıt (Google `fields`): yalnız ekranın kullandığı alanlar istenir. Not (açıklama), katılımcı e-postaları,
 * konferans, ekler ve düzenleyicinin kimliği Google'dan hiç gelmez. `maxAttendees=1` ile katılımcı listesinde yalnız
 * kullanıcının kendisi kalır (davete yanıtı için).
 *
 * Aynı etkinliğin kopyalarını ayıklamak için (iki takvim ya da iki hesap): `iCalUID` + tekrar örneğinin
 * `originalStartTime`'ı eşleştirme anahtarıdır; hangi kopyanın kalacağı düzenlenebilirlikten seçilir: takvim erişimi
 * (cevabın üstündeki `accessRole`), `organizer(self)` (yalnız "düzenleyici bu takvim mi" bayrağı; e-posta değil),
 * `guestsCanModify`, `locked`. Bu alanlar istemciye gitmez.
 */
export const DISPLAY_EVENT_FIELDS =
  "accessRole,nextPageToken,items(id,iCalUID,status,summary,location,start,end,originalStartTime,recurringEventId," +
  "transparency,eventType,attendees(self,responseStatus),organizer(self),guestsCanModify,locked,htmlLink)";
const DISPLAY_LINK_HOSTS = new Set(["www.google.com", "calendar.google.com"]);

/** Ekranda gösterilmeyen etkinlik türleri: çalışma yeri işareti ("Ev", "Ofis") bir etkinlik değil, gün etiketidir. */
const HIDDEN_DISPLAY_EVENT_TYPES = new Set(["workingLocation"]);

function displayLink(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && DISPLAY_LINK_HOSTS.has(url.hostname) ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Bir etkinliğin bir takvimdeki (bir hesaptaki) kopyası. Aynı etkinliğin kopyaları `matchKey` ile eşleşir; ayıklama
 * alanları (`matchKey`, düzenlenebilirlik) yalnız sunucu içindir.
 */
type DisplayCopy = {
  event: DisplayEvent;
  startMs: number;
  endMs: number;
  /** iCalUID (+ tekrar örneğinin özgün başlangıcı); iCalUID yoksa Google etkinlik kimliği. */
  matchKey: string;
  /** Etkinlik düzeyinde değiştirilebilir: kilitli değil, kullanıcı düzenleyici ya da misafirler değiştirebilir. */
  eventEditable: boolean;
  /** Takvim erişimi (events.list `accessRole`, yoksa takvim listesi); bilinmiyorsa null. */
  access: CalendarAccess | null;
};

/**
 * Kopya eşleştirme anahtarı. Tekrarlayan serinin bütün örnekleri aynı iCalUID'yi taşır (RFC 5545: örnek = UID +
 * RECURRENCE-ID): örnek, özgün başlangıcıyla (`originalStartTime`) ayrılır. Zaman damgası anlık değere çevrilir (iki
 * kopya farklı ofsetle yazabilir).
 */
function displayMatchKey(raw: Record<string, unknown>, id: string): string {
  const uid = typeof raw.iCalUID === "string" && raw.iCalUID.length > 0 ? raw.iCalUID : null;
  if (!uid) return `id:${id}`;
  let instance = "";
  const original = isRecord(raw.originalStartTime) ? raw.originalStartTime : null;
  if (original && typeof original.dateTime === "string") {
    const ms = Date.parse(original.dateTime);
    instance = Number.isFinite(ms) ? String(ms) : original.dateTime;
  } else if (original && typeof original.date === "string") {
    instance = original.date;
  }
  return `uid:${uid}\u0000${instance}`;
}

/** Ham etkinlik → ekran kopyası. İptal edilmiş, reddedilmiş ya da gizli türdeki etkinlik → null. */
function toDisplayCopy(raw: unknown, calendarId: string, access: CalendarAccess | null): DisplayCopy | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.eventType === "string" && HIDDEN_DISPLAY_EVENT_TYPES.has(raw.eventType)) return null;
  // access null: canEdit yalnız etkinlik düzeyinden (kilit, düzenleyici, guestsCanModify); takvim erişimi ayrıca bakılır.
  const event = normalizeEvent(raw, calendarId, null);
  if (!event || event.myResponse === "declined") return null;
  const interval = eventIntervalMs(event);
  const display: DisplayEvent = {
    id: event.id,
    calendarId,
    title: toPlainText(raw.summary, { maxLength: DISPLAY_TEXT_LIMITS.title }),
    allDay: event.allDay,
    start: { date: event.start.date, time: event.start.time },
    end: { date: event.end.date, time: event.end.time },
    recurring: event.recurring,
  };
  const location = toPlainText(raw.location, { maxLength: DISPLAY_TEXT_LIMITS.location });
  if (location) display.location = location;
  const link = displayLink(event.htmlLink);
  if (link) display.link = link;
  if (event.myResponse === "tentative" || event.myResponse === "needsAction") display.tentative = true;
  return {
    event: display,
    startMs: interval.startMs,
    endMs: interval.endMs,
    matchKey: displayMatchKey(raw, event.id),
    eventEditable: event.canEdit,
    access,
  };
}

/** Seçim normalizasyonu: null/undefined → birincil takvim; tekrarlar atılır; en çok 10. Boş dizi boş kalır. */
function normalizeDisplayCalendarIds(value: unknown): string[] {
  if (value === undefined || value === null) return ["primary"];
  if (!Array.isArray(value)) throw invalidInput("Takvim listesi dizi olmalı.");
  const ids = Array.from(new Set(value.map((id) => assertId(id, "Takvim kimliği"))));
  if (ids.length > MAX_DISPLAY_CALENDARS) throw invalidInput(`En fazla ${MAX_DISPLAY_CALENDARS} takvim gösterilebilir.`);
  return ids;
}

async function fetchDisplayCalendarEvents(
  auth: GoogleCalendarAuth,
  calendarId: string,
  range: ResolvedDateRange,
  options: GoogleCalendarRequestOptions,
): Promise<{ requestedId: string; copies: DisplayCopy[]; hasMore: boolean }> {
  const copies: DisplayCopy[] = [];
  let pageToken: string | undefined;
  let pages = 0;
  do {
    const { body } = await googleRequest(
      auth,
      {
        method: "GET",
        path: `/calendars/${encodeSegment(calendarId)}/events`,
        query: {
          singleEvents: true,
          orderBy: "startTime",
          timeZone: CALENDAR_TIME_ZONE,
          timeMin: range.timeMin,
          timeMax: range.timeMax,
          maxResults: DISPLAY_PAGE_SIZE,
          maxAttendees: 1,
          fields: DISPLAY_EVENT_FIELDS,
          pageToken,
        },
        retryOnServerError: true,
      },
      options,
    );
    pages += 1;
    const page = isRecord(body) ? body : {};
    const access = typeof page.accessRole === "string" ? mapAccess(page.accessRole) : null;
    for (const item of Array.isArray(page.items) ? page.items : []) {
      const copy = toDisplayCopy(item, calendarId, access);
      if (copy) copies.push(copy);
    }
    pageToken = typeof page.nextPageToken === "string" && page.nextPageToken ? page.nextPageToken : undefined;
  } while (pageToken && pages < DISPLAY_MAX_PAGES);
  return { requestedId: calendarId, copies, hasMore: Boolean(pageToken) };
}

type AccountDisplayRead = {
  /** Okunan takvimler (birincil takvimin gerçek kimliğiyle, seçim sırasıyla). */
  calendars: DisplayCalendar[];
  /** Ayıklanmamış kopyalar, seçim sırasıyla. */
  copies: DisplayCopy[];
  failedCalendarCount: number;
  hasMore: boolean;
};

/**
 * Bir hesabın seçili takvimleri (en az bir kimlik). Takvim listesi ile etkinlikler paralel okunur (adlar ve birincil
 * takvimin gerçek kimliği listeden gelir; liste okunamazsa etkinlikler yine döner). Kimlik hatası ya da bütün
 * takvimlerin hatası fırlatılır; bir takvimin hatası diğerlerini durdurmaz.
 */
async function readDisplayAccount(
  auth: GoogleCalendarAuth,
  requested: readonly string[],
  range: ResolvedDateRange,
  options: GoogleCalendarRequestOptions,
): Promise<AccountDisplayRead> {
  const [listed, ...settled] = await Promise.allSettled([
    fetchCalendars(auth, options),
    ...requested.map((id) => fetchDisplayCalendarEvents(auth, id, range, options)),
  ]);

  const rejections = [listed, ...settled].filter((result) => result.status === "rejected");
  const reauth = rejections.find(
    (result) => isGoogleCalendarError(result.reason) && (result.reason as GoogleCalendarError).code === "reauth",
  );
  if (reauth) throw reauth.reason;

  const failed = settled.filter((result) => result.status === "rejected");
  if (failed.length === settled.length) {
    const first = failed[0]?.reason;
    throw isGoogleCalendarError(first) ? first : new GoogleCalendarError("unavailable", undefined, { cause: first });
  }

  const allCalendars = listed.status === "fulfilled" ? listed.value : [];
  const primary = allCalendars.find((calendar) => calendar.primary);
  const resolveId = (id: string) => (id === "primary" && primary ? primary.id : id);

  const calendars: DisplayCalendar[] = [];
  const copies: DisplayCopy[] = [];
  let hasMore = false;
  for (const result of settled) {
    if (result.status !== "fulfilled") continue;
    const calendarId = resolveId(result.value.requestedId);
    const known = allCalendars.find((calendar) => calendar.id === calendarId);
    if (!calendars.some((calendar) => calendar.id === calendarId)) {
      calendars.push({
        id: calendarId,
        name: known?.name ?? "Takvim",
        primary: known?.primary ?? result.value.requestedId === "primary",
      });
    }
    hasMore ||= result.value.hasMore;
    for (const copy of result.value.copies) {
      copies.push({ ...copy, access: copy.access ?? known?.access ?? null, event: { ...copy.event, calendarId } });
    }
  }
  return { calendars, copies, failedCalendarCount: failed.length, hasMore };
}

function copyEditable(copy: DisplayCopy): boolean {
  return copy.eventEditable && copy.access !== null && canWrite(copy.access);
}

/**
 * Karar 5: aynı etkinlik (aynı `matchKey`) bir kez gösterilir. Kalan kopya: düzenleyebilen (takvim yazma yetkisi +
 * etkinlik düzeyinde değiştirilebilir); ikisi de aynıysa tercih edilen (varsayılan) hesabınki; o da eşitse ilk okunan
 * (hesap sırası, sonra seçim sırası).
 */
function pickDisplayCopies<T extends DisplayCopy & { preferred: boolean }>(copies: readonly T[]): T[] {
  const byKey = new Map<string, T>();
  for (const copy of copies) {
    const current = byKey.get(copy.matchKey);
    if (!current) {
      byKey.set(copy.matchKey, copy);
      continue;
    }
    const candidateEditable = copyEditable(copy);
    const currentEditable = copyEditable(current);
    const better = candidateEditable !== currentEditable ? candidateEditable : copy.preferred && !current.preferred;
    if (better) byKey.set(copy.matchKey, copy);
  }
  return Array.from(byKey.values());
}

/** Başlangıca göre; aynı anda tüm gün önce, sonra erken biten, sonra başlık. Eşitlikte okuma sırası korunur. */
function sortDisplayCopies<T extends DisplayCopy>(copies: T[]): T[] {
  return copies.sort(
    (a, b) =>
      a.startMs - b.startMs ||
      Number(b.event.allDay) - Number(a.event.allDay) ||
      a.endMs - b.endMs ||
      a.event.title.localeCompare(b.event.title, "tr"),
  );
}

/**
 * Plan ve Bugün için TEK hesabın seçili takvimlerinin etkinlikleri (salt okunur, dar alanlar). `calendarIds` null ise
 * birincil takvim, boş dizi ise hiçbir takvim (Google'a gidilmez). Seçili takvimlerin her birinde Google'da görünür olup
 * olmadığına bakılmaz: kullanıcı onu Ayarlar'da bilerek seçmiştir. Çok hesap için `listAccountsDisplayEvents`.
 *
 * Kurallar: tekrarlayan etkinlikler tek tek örnek (singleEvents); iptal edilen, reddedilen ve çalışma yeri etkinlikleri
 * gelmez; aynı etkinlik iki takvimde görünüyorsa bir kez (iCalUID + örnek; düzenleyebilen kopya, yoksa seçimdeki ilk
 * takvim). Aralık en çok 62 gün, takvim başına en çok 4×250, toplam en çok 1500 etkinlik. Bir takvimin hatası diğerlerini
 * durdurmaz (`failedCalendarCount`); kimlik sorunu ya da bütün takvimlerin hatası fırlatılır.
 */
export async function listDisplayEvents(
  auth: GoogleCalendarAuth,
  input: { from: string; to?: string; calendarIds?: readonly string[] | null },
  options: GoogleCalendarRequestOptions = {},
): Promise<DisplayEventsResult> {
  if (!input || typeof input !== "object") throw invalidInput("Etkinlik sorgusu eksik.");
  const range = resolveDateRange(input.from, input.to, MAX_DISPLAY_RANGE_DAYS);
  const requested = normalizeDisplayCalendarIds(input.calendarIds);
  if (requested.length === 0) return { events: [], calendars: [], failedCalendarCount: 0, truncated: false };

  const read = await readDisplayAccount(shareAuth(auth), requested, range, options);
  const timed = sortDisplayCopies(pickDisplayCopies(read.copies.map((copy) => ({ ...copy, preferred: false }))));
  const limited = timed.slice(0, MAX_DISPLAY_EVENTS);
  return {
    events: limited.map((copy) => copy.event),
    calendars: read.calendars,
    failedCalendarCount: read.failedCalendarCount,
    truncated: read.hasMore || timed.length > limited.length,
  };
}

/** Çok hesaplı ekran okumasında bir hesap. */
export type DisplayAccountRequest = {
  accountId: string;
  email: string;
  /** Varsayılan hesap: aynı etkinliğin hiçbir kopyası düzenlenemiyorsa bu hesabınki gösterilir (karar 5). */
  isDefault: boolean;
  /** Bu hesabın kimliği (her hesap için ayrı `createGoogleCalendarAuth(db, userId, { accountId })`). */
  auth: GoogleCalendarAuth;
  /** Plan/Bugün seçimi: null = birincil takvim, [] = hiçbiri (Google'a gidilmez). */
  calendarIds: readonly string[] | null;
};

/** Hesabın okuma sonucu. */
export type DisplayAccountOutcome = {
  accountId: string;
  /** Hesapta seçili takvim yok: Google'a gidilmedi. */
  hidden: boolean;
  /** Hesap okunamadı (`reauth`: bağlantı yenilenmeli; diğerleri geçici). Okunduysa (ya da gizliyse) null. */
  error: GoogleCalendarErrorCode | null;
  /** Hesabın okunamayan seçili takvim sayısı (hesap okunduysa). */
  failedCalendarCount: number;
};

export type AccountsDisplayEventsResult = {
  /** Bütün hesapların etkinlikleri, başlangıca göre sıralı; aynı etkinlik bir kez (karar 5). En çok 1500. */
  events: AccountDisplayEvent[];
  /** Okunan takvimler, hesap sırasıyla; `(accountId, id)` tekil. */
  calendars: AccountDisplayCalendar[];
  /** Verilen hesap sırasıyla, her hesap için bir sonuç. */
  accounts: DisplayAccountOutcome[];
  /** Bir takvimde okunmamış sayfa kaldı ya da toplam etkinlik tavanı aşıldı. */
  truncated: boolean;
};

/**
 * Plan ve Bugün için bütün hesapların seçili takvimleri. Hesaplar paralel okunur; her hesap kendi kimliğiyle
 * (`listDisplayEvents` kurallarıyla). Bir hesabın hatası (kimlik dahil) yalnız o hesabın sonucuna yazılır, diğerlerini
 * düşürmez; bu fonksiyon yalnız geçersiz aralıkta fırlatır. Takvim ve etkinlik anahtarları hesap kimliğiyle kurulur:
 * aynı paylaşılan takvim iki hesapta da okunabilir. Aynı etkinlik iki hesapta (ya da iki takvimde) görünüyorsa bir kez:
 * düzenleyebilen kopya, yoksa varsayılan hesabınki, yoksa ilk okunan (karar 5).
 *
 * Tavanlar: seçim bütün hesaplarda toplam en çok 10 takvim olduğu için Google'a giden istek tek hesaplı okumayla aynı
 * düzeydedir (+ hesap başına bir takvim listesi); cevap toplamda en çok 1500 etkinlik.
 */
export async function listAccountsDisplayEvents(
  accounts: readonly DisplayAccountRequest[],
  input: { from: string; to?: string },
  options: GoogleCalendarRequestOptions = {},
): Promise<AccountsDisplayEventsResult> {
  if (!input || typeof input !== "object") throw invalidInput("Etkinlik sorgusu eksik.");
  if (!Array.isArray(accounts)) throw invalidInput("Hesap listesi dizi olmalı.");
  const range = resolveDateRange(input.from, input.to, MAX_DISPLAY_RANGE_DAYS);

  const settled = await Promise.allSettled(
    accounts.map(async (account) => {
      const requested = normalizeDisplayCalendarIds(account.calendarIds);
      if (requested.length === 0) return null;
      return readDisplayAccount(shareAuth(account.auth), requested, range, options);
    }),
  );

  const outcomes: DisplayAccountOutcome[] = [];
  const calendars: AccountDisplayCalendar[] = [];
  const copies: (DisplayCopy & { preferred: boolean; accountId: string })[] = [];
  let hasMore = false;
  settled.forEach((result, index) => {
    const account = accounts[index];
    if (result.status === "rejected") {
      outcomes.push({
        accountId: account.accountId,
        hidden: false,
        error: isGoogleCalendarError(result.reason) ? result.reason.code : "unavailable",
        failedCalendarCount: 0,
      });
      return;
    }
    const read = result.value;
    outcomes.push({ accountId: account.accountId, hidden: read === null, error: null, failedCalendarCount: read?.failedCalendarCount ?? 0 });
    if (!read) return;
    hasMore ||= read.hasMore;
    for (const calendar of read.calendars) {
      calendars.push({ ...calendar, accountId: account.accountId, accountEmail: account.email });
    }
    for (const copy of read.copies) copies.push({ ...copy, preferred: account.isDefault, accountId: account.accountId });
  });

  const timed = sortDisplayCopies(pickDisplayCopies(copies));
  const limited = timed.slice(0, MAX_DISPLAY_EVENTS);
  return {
    events: limited.map((copy) => ({ ...copy.event, accountId: copy.accountId })),
    calendars,
    accounts: outcomes,
    truncated: hasMore || timed.length > limited.length,
  };
}

type LoadedEvent = {
  raw: GoogleEventRaw;
  /** İptal edilmiş (silinmiş) etkinlikte null. */
  event: CalendarEvent | null;
  access: CalendarAccess | null;
};

async function loadEvent(
  auth: GoogleCalendarAuth,
  calendarId: string,
  eventId: string,
  options: GoogleCalendarRequestOptions,
): Promise<LoadedEvent> {
  const [eventResult, calendarResult] = await Promise.allSettled([
    googleRequest(
      auth,
      {
        method: "GET",
        path: `/calendars/${encodeSegment(calendarId)}/events/${encodeSegment(eventId)}`,
        query: { timeZone: CALENDAR_TIME_ZONE },
        retryOnServerError: true,
      },
      options,
    ),
    fetchCalendarEntry(auth, calendarId, options),
  ]);
  if (eventResult.status === "rejected") throw eventResult.reason;

  let access: CalendarAccess | null = null;
  if (calendarResult.status === "fulfilled") {
    const calendar = calendarResult.value;
    // Yalnız Google'da görünür takvimler okunur/değiştirilir.
    if (calendar && !calendar.selected) throw new GoogleCalendarError("not_found");
    access = calendar?.access ?? null;
  } else if (isGoogleCalendarError(calendarResult.reason) && calendarResult.reason.code === "reauth") {
    throw calendarResult.reason;
  }

  const raw = eventResult.value.body;
  if (!isRecord(raw)) throw new GoogleCalendarError("unavailable", "Google Takvim yanıtı okunamadı.");
  const typed = raw as GoogleEventRaw;
  if (typed.status === "cancelled") return { raw: typed, event: null, access };
  const event = normalizeEvent(typed, calendarId, access);
  if (!event) throw new GoogleCalendarError("unavailable", "Etkinlik okunamadı.");
  return { raw: typed, event, access };
}

/** Tek etkinlik (kullanıcının yetkisi ve diğer katılımcı sayısıyla); silinmişse `not_found`. */
export async function getEvent(
  auth: GoogleCalendarAuth,
  input: { calendarId: string; eventId: string },
  options: GoogleCalendarRequestOptions = {},
): Promise<CalendarEvent> {
  const calendarId = assertId(input?.calendarId, "Takvim kimliği");
  const eventId = assertId(input?.eventId, "Etkinlik kimliği");
  const loaded = await loadEvent(shareAuth(auth), calendarId, eventId, options);
  if (!loaded.event) throw new GoogleCalendarError("not_found");
  return loaded.event;
}

// ---------------------------------------------------------------------------------------------------------------
// Yazma

function buildInsertBody(event: NewCalendarEvent, clientEventId: string | undefined): Record<string, unknown> {
  if (!isRecord(event)) throw invalidInput("Etkinlik bilgisi eksik.");
  const title = normalizeWriteText(event.title, { label: "Başlık", maxLength: WRITE_TEXT_LIMITS.title, required: true });
  const location = normalizeWriteText(event.location, { label: "Konum", maxLength: WRITE_TEXT_LIMITS.location });
  const notes = normalizeWriteText(event.notes, { label: "Not", maxLength: WRITE_TEXT_LIMITS.notes, multiline: true });
  const timing = resolveTiming(event.timing);

  const body: Record<string, unknown> = {
    summary: title,
    start: timing.google.start,
    end: timing.google.end,
    extendedProperties: { private: { [LUMIMATE_PROPERTY_KEY]: "1" } },
  };
  if (clientEventId !== undefined) body.id = clientEventId;
  if (location) body.location = location;
  if (notes) body.description = notes;
  if (event.recurrence !== undefined && event.recurrence !== null) {
    body.recurrence = buildRecurrence(event.recurrence, { date: timing.startDate, time: timing.startTime });
  }
  return body;
}

/**
 * Yeni etkinlik (davetli yok, `sendUpdates=none`, `extendedProperties.private.lumimate = "1"`).
 * `clientEventId` verilirse etkinlik kimliği olur (base32hex: `0-9a-v`, 5-1024; `clientEventIdFromUuid`): 409
 * "zaten var" başarı sayılır ve mevcut etkinlik döner (çift onay çift etkinlik açmaz). Kimlik verilmezse 5xx/ağ
 * hatasında yeniden denenmez (çift kayıt riski); verilirse bir kez denenir.
 */
export async function insertEvent(
  auth: GoogleCalendarAuth,
  input: { calendarId?: string; event: NewCalendarEvent; clientEventId?: string },
  options: GoogleCalendarRequestOptions = {},
): Promise<InsertEventResult> {
  if (!isRecord(input)) throw invalidInput("Etkinlik bilgisi eksik.");
  const calendarId = assertId(input.calendarId ?? "primary", "Takvim kimliği");
  const clientEventId = input.clientEventId;
  if (clientEventId !== undefined && !isValidClientEventId(clientEventId)) {
    throw invalidInput("İstemci etkinlik kimliği yalnız 0-9 ve a-v karakterlerinden oluşmalı (5-1024).");
  }
  const body = buildInsertBody(input.event, clientEventId);
  const shared = shareAuth(auth);

  try {
    const { body: created } = await googleRequest(
      shared,
      {
        method: "POST",
        path: `/calendars/${encodeSegment(calendarId)}/events`,
        query: { sendUpdates: "none" },
        body,
        retryOnServerError: clientEventId !== undefined,
      },
      options,
    );
    const event = normalizeEvent(created, calendarId, "writer");
    if (!event) throw new GoogleCalendarError("unavailable", "Oluşturulan etkinlik okunamadı.");
    return { event, alreadyExisted: false };
  } catch (error) {
    const duplicate = clientEventId !== undefined && isGoogleCalendarError(error) && error.status === 409;
    if (!duplicate) throw error;
  }
  if (clientEventId === undefined) throw new GoogleCalendarError("conflict", undefined, { status: 409 });

  // 409: aynı kimlikle etkinlik zaten var (önceki onay ya da 5xx sonrası tekrar). Bizim etkinliğimiz mi bak.
  let existing: LoadedEvent;
  try {
    existing = await loadEvent(shared, calendarId, clientEventId, options);
  } catch (error) {
    if (isGoogleCalendarError(error) && error.code === "not_found") {
      throw new GoogleCalendarError("conflict", "Bu etkinlik kimliği kullanılamıyor.", { status: 409 });
    }
    throw error;
  }
  if (!existing.event) {
    throw new GoogleCalendarError("conflict", "Bu istekle oluşturulan etkinlik daha önce silinmiş.", { status: 409 });
  }
  if (!existing.event.createdByLumiMate) {
    throw new GoogleCalendarError("conflict", "Etkinlik kimliği başka bir etkinlikle çakıştı.", { status: 409 });
  }
  return { event: existing.event, alreadyExisted: true };
}

const CHANGE_KEYS = new Set(["title", "timing", "location", "notes", "appendNotes"]);

function buildPatchBody(changes: CalendarEventChanges): { body: Record<string, unknown>; appendNotes?: string } {
  if (!isRecord(changes)) throw invalidInput("Değişiklik bilgisi eksik.");
  const keys = Object.keys(changes).filter((key) => (changes as Record<string, unknown>)[key] !== undefined);
  for (const key of keys) if (!CHANGE_KEYS.has(key)) throw invalidInput(`Bilinmeyen değişiklik alanı: ${key.slice(0, 40)}.`);
  if (keys.length === 0) throw invalidInput("En az bir değişiklik gerekli.");
  if (changes.notes !== undefined && changes.appendNotes !== undefined) {
    throw invalidInput("Not ya tamamen değiştirilir ya da sonuna eklenir; ikisi birlikte olmaz.");
  }

  const body: Record<string, unknown> = {};
  if (changes.title !== undefined) {
    body.summary = normalizeWriteText(changes.title, { label: "Başlık", maxLength: WRITE_TEXT_LIMITS.title, required: true });
  }
  if (changes.location !== undefined) {
    body.location = normalizeWriteText(changes.location, { label: "Konum", maxLength: WRITE_TEXT_LIMITS.location }) ?? "";
  }
  if (changes.notes !== undefined) {
    body.description =
      normalizeWriteText(changes.notes, { label: "Not", maxLength: WRITE_TEXT_LIMITS.notes, multiline: true }) ?? "";
  }
  if (changes.timing !== undefined) {
    const timing = resolveTiming(changes.timing);
    // PATCH iç nesneleri birleştirir: tüm gün ↔ saatli geçişte karşı alanlar null ile silinir.
    body.start = timing.allDay
      ? { date: timing.google.start.date, dateTime: null, timeZone: null }
      : { dateTime: timing.google.start.dateTime, timeZone: timing.google.start.timeZone, date: null };
    body.end = timing.allDay
      ? { date: timing.google.end.date, dateTime: null, timeZone: null }
      : { dateTime: timing.google.end.dateTime, timeZone: timing.google.end.timeZone, date: null };
  }
  let appendNotes: string | undefined;
  if (changes.appendNotes !== undefined) {
    appendNotes = normalizeWriteText(changes.appendNotes, {
      label: "Eklenecek not",
      maxLength: WRITE_TEXT_LIMITS.notes,
      multiline: true,
      required: true,
    });
  }
  return { body, appendNotes };
}

function assertWritable(loaded: LoadedEvent, etag: string, action: "değiştirilemez" | "silinemez"): CalendarEvent {
  const event = loaded.event;
  if (!event) throw new GoogleCalendarError("not_found");
  if (loaded.raw.etag !== etag) throw new GoogleCalendarError("conflict");
  if (Array.isArray(loaded.raw.recurrence)) {
    throw invalidInput(`Tekrarlayan serinin tamamı bu sürümde ${action}; serinin tek bir örneğini seç.`);
  }
  if (!event.canEdit) throw new GoogleCalendarError("forbidden");
  return event;
}

/**
 * Etkinliği (tekrarlayansa yalnız o örneği) değiştirir. Önce etkinlik okunur: sürüm (etag) farklıysa `conflict`,
 * yetki yoksa `forbidden`, seri ana kaydıysa `invalid`. Sonra `If-Match` + `sendUpdates=none` ile PATCH; 412 →
 * `conflict`. Başka katılımcısı olan etkinlik değiştirilebilir (onların takviminde de değişir, e-posta gitmez);
 * sonuç `otherAttendeeCount` ve `isOrganizer` taşır. 5xx'te yeniden denenmez.
 */
export async function patchEvent(
  auth: GoogleCalendarAuth,
  input: { calendarId: string; eventId: string; changes: CalendarEventChanges; etag: string },
  options: GoogleCalendarRequestOptions = {},
): Promise<PatchEventResult> {
  const calendarId = assertId(input?.calendarId, "Takvim kimliği");
  const eventId = assertId(input?.eventId, "Etkinlik kimliği");
  const etag = assertEtag(input?.etag);
  const { body, appendNotes } = buildPatchBody(input.changes);
  const shared = shareAuth(auth);

  const loaded = await loadEvent(shared, calendarId, eventId, options);
  const previous = assertWritable(loaded, etag, "değiştirilemez");
  if (appendNotes !== undefined) {
    const existing = typeof loaded.raw.description === "string" ? loaded.raw.description.trimEnd() : "";
    const description = existing ? `${existing}\n\n${appendNotes}` : appendNotes;
    if (description.length > WRITE_TEXT_LIMITS.description) throw invalidInput("Etkinlik açıklaması çok uzun olur.");
    body.description = description;
  }

  const { body: updated } = await googleRequest(
    shared,
    {
      method: "PATCH",
      path: `/calendars/${encodeSegment(calendarId)}/events/${encodeSegment(eventId)}`,
      query: { sendUpdates: "none" },
      body,
      ifMatch: etag,
      retryOnServerError: false,
    },
    options,
  );
  const event = normalizeEvent(updated, calendarId, loaded.access);
  if (!event) throw new GoogleCalendarError("unavailable", "Güncellenen etkinlik okunamadı.");
  return { event, previous };
}

/**
 * Etkinliği (tekrarlayansa yalnız o örneği) siler. `patchEvent` ile aynı ön denetimler; `If-Match` +
 * `sendUpdates=none`; 412 → `conflict`; 404/410 ya da zaten iptal edilmiş → başarı (`alreadyDeleted: true`).
 */
export async function deleteEvent(
  auth: GoogleCalendarAuth,
  input: { calendarId: string; eventId: string; etag: string },
  options: GoogleCalendarRequestOptions = {},
): Promise<DeleteEventResult> {
  const calendarId = assertId(input?.calendarId, "Takvim kimliği");
  const eventId = assertId(input?.eventId, "Etkinlik kimliği");
  const etag = assertEtag(input?.etag);
  const shared = shareAuth(auth);

  let loaded: LoadedEvent;
  try {
    loaded = await loadEvent(shared, calendarId, eventId, options);
  } catch (error) {
    if (isGoogleCalendarError(error) && error.code === "not_found" && (error.status === 404 || error.status === 410)) {
      return { alreadyDeleted: true, event: null };
    }
    throw error;
  }
  if (!loaded.event) return { alreadyDeleted: true, event: null };
  const event = assertWritable(loaded, etag, "silinemez");

  try {
    await googleRequest(
      shared,
      {
        method: "DELETE",
        path: `/calendars/${encodeSegment(calendarId)}/events/${encodeSegment(eventId)}`,
        query: { sendUpdates: "none" },
        ifMatch: etag,
        retryOnServerError: true,
      },
      options,
    );
  } catch (error) {
    if (isGoogleCalendarError(error) && error.code === "not_found") return { alreadyDeleted: true, event };
    throw error;
  }
  return { alreadyDeleted: false, event };
}
