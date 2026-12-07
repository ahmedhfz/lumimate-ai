/**
 * Google Calendar istemci katmanının alan tipleri. Kimlik (OAuth, belirteç saklama) bu katmanın dışındadır:
 * istemci yalnız `GoogleCalendarAuth` arayüzünü kullanır.
 *
 * Tarih/saat sözleşmesi: bütün yerel değerler Europe/Istanbul'dadır; tarih `YYYY-MM-DD`, saat `HH:MM` (24 saat).
 */

import type { GoogleCalendarErrorCode } from "./errors.ts";

/**
 * Kimlik sağlayıcı. `getAccessToken` geçerli bir erişim belirteci döner; `refreshAccessToken` belirteci zorla yeniler.
 * Kullanıcının yeniden bağlanması gerekiyorsa (refresh token iptal, invalid_grant) ikisi de
 * `GoogleCalendarError("reauth")` fırlatmalıdır; başka bir hata `unavailable` sayılır.
 */
export type GoogleCalendarAuth = {
  getAccessToken(): Promise<string>;
  refreshAccessToken(): Promise<string>;
};

// --- Google hesapları (çok hesap; migration 20261123100000) -------------------------------------------------------

export type GoogleCalendarAccountStatus = "active" | "needs_reauth";

/** needs_reauth nedeni (sabit kodlar; veritabanı başka değer kabul etmez). */
export type GoogleCalendarReauthReason = "invalid_grant" | "scope_missing" | "decrypt_failed";

/**
 * Hesabın Google'da VERDİĞİ izinler (saklanan kapsamlardan türetilir). Durumdan bağımsızdır: needs_reauth hesapta
 * kapsamlar gösterim için kalır. Bir yeteneğin KULLANILABİLMESİ ayrıca `status === "active"` ister
 * (`canUseGoogleAccount`).
 */
export type GoogleAccountCapabilities = {
  /** İki zorunlu takvim kapsamı (calendar.events + calendar.calendarlist.readonly). */
  calendar: boolean;
  /** İsteğe bağlı Google Tasks kapsamı (`https://www.googleapis.com/auth/tasks`). Mevcut eski bağlantılarda yok. */
  tasks: boolean;
};

/** Sunucu içi hesap görünümü (`list_google_calendar_accounts`). Şifreli metin ve key_id taşımaz. */
export type GoogleCalendarAccount = {
  id: string;
  /** Google kullanıcı kimliği (hesap anahtarı). İstemciye gönderilmez. */
  googleSub: string;
  /** Gösterim e-postası (değişebilir; kimlik `googleSub`'dır). */
  email: string;
  status: GoogleCalendarAccountStatus;
  /** Yalnız needs_reauth iken dolu. */
  lastError: GoogleCalendarReauthReason | null;
  /** Kullanıcı başına tam bir varsayılan hesap (hesap varsa). Asistan hesap söylenmezse buraya yazar. */
  isDefault: boolean;
  scopes: string[];
  capabilities: GoogleAccountCapabilities;
  /** Plan/Bugün seçimi: null = birincil takvim, [] = hiçbiri. Bütün hesaplarda toplam en çok 10 (null = 1 sayılır). */
  calendarIds: string[] | null;
  /** Son (yeniden) bağlanma anı, ISO. */
  connectedAt: string;
  /** Hesabın ilk eklendiği an, ISO; liste bu sırayla gelir (en eski önce). */
  createdAt: string;
};

/** İstemciye giden hesap (`GET /api/integrations/google-calendar` → `accounts[]`): googleSub ve ham kapsamlar yok. */
export type GoogleCalendarAccountView = {
  id: string;
  email: string;
  status: GoogleCalendarAccountStatus;
  lastError: GoogleCalendarReauthReason | null;
  isDefault: boolean;
  connectedAt: string;
  capabilities: GoogleAccountCapabilities;
  calendarIds: string[] | null;
};

/** İsteğe bağlı çalışma bağımlılıkları (testte sahte `fetch`/`sleep`; route'ta istemci kopunca iptal için `signal`). */
export type GoogleCalendarRequestOptions = {
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  /** İstek başına zaman aşımı; varsayılan 8000 ms. */
  timeoutMs?: number;
  signal?: AbortSignal;
};

/** Google `writerWithoutPrivateAccess` → `writer`; tanınmayan/eksik rol → `reader` (yazma yok). */
export type CalendarAccess = "owner" | "writer" | "reader" | "freeBusyReader";

export type CalendarSummary = {
  /** Google takvim kimliği; çoğu zaman bir e-posta adresidir, modele verilmez (bkz. sanitize.ts `calendarKey`). */
  id: string;
  /** Kullanıcının verdiği ad (summaryOverride) ya da takvim adı; kontrol karakterlerinden arındırılmış, kırpılmış. */
  name: string;
  primary: boolean;
  access: CalendarAccess;
  /** Google arayüzünde görünür mü; yalnız bunlar okunur. */
  selected: boolean;
  timeZone?: string;
};

/**
 * Etkinlik başlangıç/bitiş anı.
 * - Saatli: `date` + `time` İstanbul yerel; `iso` ofsetli RFC3339 (`2026-11-12T10:00:00+03:00`).
 * - Tüm gün: `time` null; `date` ve `iso` aynı `YYYY-MM-DD`. Tüm gün `end.date` DAHİL son gündür
 *   (Google'ın hariç bitişinden bir gün geri).
 */
export type CalendarMoment = {
  date: string;
  time: string | null;
  iso: string;
};

export type CalendarResponseStatus = "needsAction" | "declined" | "tentative" | "accepted";

/** Dar, normalize edilmiş etkinlik. Ham Google yanıtı (katılımcı e-postaları, konferans, ekler) taşınmaz. */
export type CalendarEvent = {
  id: string;
  calendarId: string;
  /** Düz metin (HTML ayıklanmış, kontrol karakterleri atılmış); başlıksızsa boş dize. */
  title: string;
  start: CalendarMoment;
  end: CalendarMoment;
  allDay: boolean;
  location?: string;
  /** Açıklamanın düz metin hâli (HTML ayıklanmış; bağlantılar korunur). */
  notes?: string;
  /** Tekrarlayan serinin bir örneği mi (okumada örnekler tek tek gelir). */
  recurring: boolean;
  recurringEventId?: string;
  /** Zamanı meşgul eder mi: şeffaf değil, reddedilmemiş, iptal edilmemiş. */
  busy: boolean;
  /** Kullanıcının katılımcı olarak yanıtı (kendisi katılımcı listesindeyse). */
  myResponse?: CalendarResponseStatus;
  /** Kullanıcı ve oda/kaynak dışındaki katılımcı sayısı. Değişiklik bunların takviminde de görünür. */
  otherAttendeeCount: number;
  /** Etkinliğin düzenleyicisi bu takvim mi (Google `organizer.self`). */
  isOrganizer: boolean;
  /** Kullanıcı bu etkinliği değiştirip silebilir mi (takvim yazma yetkisi + düzenleyici ya da guestsCanModify, kilitli değil). */
  canEdit: boolean;
  /** LumiMate'in oluşturduğu etkinlik mi (`extendedProperties.private.lumimate === "1"`). */
  createdByLumiMate: boolean;
  etag: string;
  htmlLink?: string;
};

/**
 * Yazma için zaman girdisi.
 * - Saatli: `endDate` verilmezse `date` kabul edilir; gece yarısını geçen etkinlikte `endDate` verilmelidir.
 * - Tüm gün: `endDate` DAHİL son gündür (verilmezse tek gün); Google'a hariç (+1 gün) gönderilir.
 */
export type CalendarEventTiming =
  | { allDay: true; date: string; endDate?: string }
  | { allDay: false; date: string; startTime: string; endTime: string; endDate?: string };

export type RecurrenceFrequency = "daily" | "weekly" | "monthly";

/**
 * Basit tekrar kuralı (RRULE sunucuda üretilir; ham RRULE kabul edilmez).
 * - weekdays: yalnız haftalıkta; 1 = Pazartesi … 7 = Pazar. Verilmezse başlangıç gününün haftanın günü.
 * - until (dahil son gün) ve count (2-365) birlikte verilemez; ikisi de yoksa tekrar süresizdir.
 */
export type RecurrenceInput = {
  frequency: RecurrenceFrequency;
  weekdays?: number[];
  until?: string;
  count?: number;
};

export type NewCalendarEvent = {
  title: string;
  timing: CalendarEventTiming;
  location?: string;
  notes?: string;
  recurrence?: RecurrenceInput;
};

/**
 * Değişiklik alanları. `location`/`notes` için boş dize alanı temizler. `appendNotes`, mevcut açıklamayı (HTML ve
 * bağlantılarıyla) koruyup sonuna ekler; `notes` ile birlikte verilemez.
 */
export type CalendarEventChanges = {
  title?: string;
  timing?: CalendarEventTiming;
  location?: string;
  notes?: string;
  appendNotes?: string;
};

export type ListEventsInput = {
  /** İlk gün (dahil). */
  from: string;
  /** Son gün (dahil); verilmezse `from`. Aralık en fazla 31 gün. */
  to?: string;
  /** Verilmezse Google'da görünür (selected) takvimler; verilirse yalnız bunların görünür olanları. En fazla 10. */
  calendarIds?: string[];
  /** Serbest metin araması (Google `q`). */
  query?: string;
};

export type FailedCalendar = {
  calendarId: string;
  name?: string;
  code: GoogleCalendarErrorCode;
};

export type ListEventsResult = {
  /** Başlangıca göre sıralı, en fazla 50. */
  events: CalendarEvent[];
  /** 50 tavanı aşıldı ya da bir takvimde okunmamış sayfa kaldı. */
  truncated: boolean;
  /** Toplanan (tekilleştirilmiş) etkinlik sayısı; `truncated` iken alt sınırdır. */
  totalFound: number;
  /** Okunamayan takvimler (diğerlerinin sonuçları yine döner). */
  failedCalendars: FailedCalendar[];
  /** Sorgulanan takvimler (adlar için). */
  calendars: CalendarSummary[];
  /** 10 takvim tavanı yüzünden sorgulanmayan görünür takvim sayısı. */
  skippedCalendarCount: number;
};

export type FreeSlotsOptions = {
  from: string;
  to?: string;
  /** 15-480 dakika. */
  durationMinutes: number;
  /** Varsayılan "09:00". */
  dayStart?: string;
  /** Varsayılan "18:00". */
  dayEnd?: string;
  /** Şimdiden önceki zaman boş sayılmaz; varsayılan `new Date()`. */
  now?: Date;
  /** Tüm gün etkinlikler meşgul sayılsın mı; varsayılan false. */
  allDayBusy?: boolean;
  /** Varsayılan ve tavan 10. */
  maxSlots?: number;
};

export type FreeSlot = {
  date: string;
  /** Boş aralığın başı ve sonu (İstanbul yerel); aralık en az `durationMinutes` uzunluğundadır. */
  start: string;
  end: string;
  minutes: number;
  startIso: string;
  endIso: string;
};

export type FreeSlotsComputation = {
  slots: FreeSlot[];
  /** Tavandan fazla boş aralık vardı. */
  truncated: boolean;
  /** Meşgul işaretli olduğu hâlde (allDayBusy false olduğu için) hesaba katılmayan tüm gün etkinlik sayısı. */
  ignoredAllDayBusyCount: number;
};

export type FreeSlotsResult = FreeSlotsComputation & {
  /** false ise bazı takvimler okunamadı ya da etkinlik tavanı aşıldı: boş görünen aralıklar dolu olabilir. */
  complete: boolean;
  failedCalendars: FailedCalendar[];
};

/** Ekran (Plan, Bugün) için yerel an: İstanbul tarihi ve saatli etkinlikte saat. */
export type DisplayMoment = {
  date: string;
  /** Tüm gün etkinlikte null. */
  time: string | null;
};

/**
 * Plan ve Bugün'de gösterilen salt-okunur etkinlik. Bilinçli olarak dar: not (açıklama), katılımcılar, konferans,
 * ekler ve düzenleme yetkisi yoktur; bunlar Google'dan hiç istenmez (`fields`). Tüm gün etkinlikte `end.date` DAHİL son
 * gündür; saatli etkinlik gece yarısını geçebilir (`end.date` sonraki gün).
 */
export type DisplayEvent = {
  /** Google etkinlik kimliği (tekrarlayan etkinlikte o tekrarın kimliği). */
  id: string;
  calendarId: string;
  /** Düz metin; başlıksızsa boş dize (arayüz "(başlıksız)" yazar). */
  title: string;
  allDay: boolean;
  start: DisplayMoment;
  end: DisplayMoment;
  location?: string;
  /** Etkinliğin Google Takvim'deki adresi (yalnız https, Google alan adı). */
  link?: string;
  recurring: boolean;
  /** Kullanıcı davete "belki" dedi ya da henüz yanıtlamadı. Reddedilen etkinlik hiç gelmez. */
  tentative?: boolean;
  /**
   * Etkinliğin okunduğu Google hesabı. Çok hesaplı okumada (`listAccountsDisplayEvents`) hep dolu; tek hesaplı
   * `listDisplayEvents`'te yok. Takvim ve etkinlik kimlikleri hesaplar arasında tekil değildir (paylaşılan takvim iki
   * hesapta da görünür): her anahtar hesap kimliğiyle kurulur.
   */
  accountId?: string;
};

export type DisplayCalendar = {
  id: string;
  /** Kullanıcının verdiği ad ya da takvim adı (temizlenmiş, kırpılmış). */
  name: string;
  primary: boolean;
  /** Takvimin okunduğu Google hesabı (çok hesaplı okumada hep dolu). Takvim `(accountId, id)` çiftiyle tekildir. */
  accountId?: string;
  /** O hesabın gösterim e-postası (çok hesaplı okumada hep dolu). */
  accountEmail?: string;
};

/** Çok hesaplı ekran etkinliği (`listAccountsDisplayEvents`, Plan/Bugün istemcisi): hesap kimliği zorunlu. */
export type AccountDisplayEvent = DisplayEvent & { accountId: string };

/** Çok hesaplı ekran takvimi: hesap kimliği ve e-postası zorunlu. */
export type AccountDisplayCalendar = DisplayCalendar & { accountId: string; accountEmail: string };

export type DisplayEventsResult = {
  /** Başlangıca göre sıralı; aynı etkinlik iki takvimde görünüyorsa bir kez. */
  events: DisplayEvent[];
  /** Okunan takvimler (adlar için). */
  calendars: DisplayCalendar[];
  /** Okunamayan (silinmiş, erişimi kalkmış ya da geçici hata) seçili takvim sayısı. */
  failedCalendarCount: number;
  /** Etkinlik tavanı aşıldı: liste eksik. */
  truncated: boolean;
};

export type InsertEventResult = {
  event: CalendarEvent;
  /** Aynı `clientEventId` ile daha önce oluşturulmuştu (çift onay); mevcut etkinlik döndü. */
  alreadyExisted: boolean;
};

export type PatchEventResult = {
  event: CalendarEvent;
  previous: CalendarEvent;
};

export type DeleteEventResult = {
  /** Etkinlik zaten silinmişti (404/410 ya da iptal edilmiş). */
  alreadyDeleted: boolean;
  /** Silinmeden önceki hâli; zaten silinmişse null. */
  event: CalendarEvent | null;
};
