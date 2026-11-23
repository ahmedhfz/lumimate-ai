// Sentetik okuma cevapları: hesabın gerçek verisi bu aralıkta boş (Kasım 2026'da 0 görev, Google Takvim bağlı değil).
// Dolu hafta, yoğun gün, uzun ad, çakışan saat, tekrarlı görev ve takvim etkinliği durumlarını üretmek için YALNIZ okuma
// isteklerinin (list_tasks_in_date_range RPC'si, task_recurrences GET'i, get_task_reminder_settings RPC'si ve salt-okunur
// Google Takvim etkinlik POST'u) cevabı route.fulfill ile değiştirilir. Yazmalar yine kalkana düşer (route.fallback).

import type { BrowserContext, Route } from "@playwright/test";

export const TODAY = "2026-11-22";
const USER = "00000000-0000-4000-8000-00000000a11d";

type Row = Record<string, unknown>;
let seq = 0;

function id(prefix: string) {
  seq += 1;
  return `${prefix}-0000-4000-8000-${String(seq).padStart(12, "0")}`;
}

function ts(date: string, time: string | null) {
  return time ? `${date}T${time}:00+03:00` : null;
}

type TaskSpec = {
  date: string;
  start: string;
  end?: string | null;
  title: string;
  category?: string;
  color?: string;
  status?: "todo" | "done";
  priority?: "low" | "medium" | "high" | "urgent";
  description?: string;
  rec?: { id: string; kind: "daily" | "weekdays" | "weekly" | "monthly"; weekdays?: number[]; endsOn?: string | null };
};

function row(spec: TaskSpec): Row {
  return {
    id: id("7a5c0000"),
    title: spec.title,
    description: spec.description ?? null,
    status: spec.status ?? "todo",
    priority: spec.priority ?? "medium",
    due_date: spec.date,
    start_time: ts(spec.date, spec.start),
    end_time: spec.end === undefined ? ts(spec.date, addMinutes(spec.start, 60)) : ts(spec.date, spec.end),
    completed_at: spec.status === "done" ? ts(spec.date, spec.start) : null,
    created_at: "2026-11-01T09:00:00+03:00",
    xp_reward: 10,
    category: spec.category ?? "İş",
    color: spec.color ?? null,
    recurrence_id: spec.rec?.id ?? null,
    occurrence_date: spec.rec ? spec.date : null,
    recurrence_kind: spec.rec?.kind ?? null,
    recurrence_weekdays: spec.rec?.weekdays ?? null,
    recurrence_month_day: null,
    recurrence_ends_on: spec.rec?.endsOn ?? null,
    recurrence_active: spec.rec ? true : null,
  };
}

function addMinutes(time: string, minutes: number) {
  const [h, m] = time.split(":").map(Number);
  const total = Math.min(h * 60 + m + minutes, 23 * 60 + 59);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

export const REC_MEDITATION = "7ec00000-0000-4000-8000-000000000001";
export const REC_WEEKLY = "7ec00000-0000-4000-8000-000000000002";

export const LONG_TITLE = "Bankaya gidip kredi kartı ekstresini ve ev sigortası poliçesini kontrol et, sonra annemi ara";
export const LONG_WORD_TITLE = "Doğumgünüpartisihazırlıklarıalışverişi";

const meditation = (date: string, status: "todo" | "done" = "todo"): TaskSpec => ({
  date,
  start: "07:30",
  end: "07:45",
  title: "Meditasyon",
  category: "Sağlık",
  status,
  rec: { id: REC_MEDITATION, kind: "weekdays", weekdays: [1, 2, 3, 4, 5] },
});

const specs: TaskSpec[] = [
  // Önceki ay sonu (ızgarada görünür)
  { date: "2026-10-27", start: "10:00", title: "Diş fırçası değiştir", category: "Kişisel", status: "done" },
  { date: "2026-10-30", start: "18:00", title: "Fatura öde", category: "Ev", status: "done" },
  // Kasım ilk haftalar
  { date: "2026-11-03", start: "09:00", title: "Proje teklifi", status: "done" },
  { date: "2026-11-03", start: "17:00", title: "Pilates", category: "Sağlık", status: "done" },
  { date: "2026-11-05", start: "12:00", title: "Doktor kontrolü", category: "Sağlık", status: "done" },
  { date: "2026-11-10", start: "08:00", title: "Haftalık plan", status: "done" },
  { date: "2026-11-11", start: "11:00", title: "Kira ödemesi", category: "Ev", status: "done" },
  { date: "2026-11-11", start: "15:00", title: "Kuaför", category: "Kişisel", status: "todo" },
  { date: "2026-11-12", start: "20:00", title: "Film gecesi", category: "Sosyal", status: "done" },
  // Bu hafta (16–22 Kasım)
  meditation("2026-11-16", "done"),
  { date: "2026-11-16", start: "08:00", end: "08:30", title: "Sabah koşusu", category: "Sağlık", status: "done" },
  { date: "2026-11-16", start: "19:00", title: "Haftalık alışveriş listesi", category: "Ev", status: "done" },
  meditation("2026-11-17", "done"),
  { date: "2026-11-17", start: "10:00", title: "Ekip toplantısı", status: "done" },
  { date: "2026-11-17", start: "14:00", end: null, title: "Raporu gönder", color: "blue", priority: "high" },
  // Yoğun gün: 8 görev (+2 etkinlik), çakışan saatler, uzun ad
  meditation("2026-11-18", "done"),
  { date: "2026-11-18", start: "09:00", end: "10:00", title: "Müşteri sunumu hazırlığı", priority: "high", status: "done" },
  { date: "2026-11-18", start: "09:30", end: "10:30", title: "Vergi beyannamesi için belgeleri topla", category: "Kişisel", priority: "urgent" },
  { date: "2026-11-18", start: "11:00", end: "11:15", title: "Kargoyu teslim al", category: "Ev" },
  { date: "2026-11-18", start: "12:30", end: "13:30", title: "Arkadaşlarla öğle yemeği", category: "Sosyal" },
  { date: "2026-11-18", start: "15:00", title: "Kütüphaneden kitapları iade et", category: "Kişisel" },
  { date: "2026-11-18", start: "17:00", end: "18:30", title: LONG_TITLE, category: "Kişisel", color: "orange" },
  { date: "2026-11-18", start: "21:00", title: "Kitap oku", category: "Kişisel", color: "pink" },
  meditation("2026-11-19"),
  { date: "2026-11-19", start: "13:00", title: LONG_WORD_TITLE, category: "Sosyal" },
  meditation("2026-11-20"),
  { date: "2026-11-20", start: "16:00", title: "Spor salonu", category: "Sağlık" },
  // Bugün (Pazar)
  {
    date: TODAY,
    start: "10:00",
    end: "11:00",
    title: "Haftalık plan gözden geçirme",
    rec: { id: REC_WEEKLY, kind: "weekly", weekdays: [7], endsOn: "2027-03-28" },
  },
  { date: TODAY, start: "10:30", end: "11:30", title: "Annemle görüntülü görüşme", category: "Sosyal", status: "done" },
  {
    date: TODAY,
    start: "13:00",
    end: "14:00",
    title: "Kış lastiklerini taktırmak için servisten randevu al ve fiyat karşılaştır",
    category: "Kişisel",
    color: "orange",
    priority: "high",
    description:
      "Üç servisten fiyat al: Kadıköy, Ataşehir ve Maltepe. Jant kapaklarını unutma. Lastik oteli fiyatını da sor; geçen yıl 1.200 TL idi.\nRandevu cumartesi öğleden sonra olsun.",
  },
  { date: TODAY, start: "18:00", end: "18:30", title: "Çamaşırları katla", category: "Ev" },
  { date: TODAY, start: "21:30", end: null, title: "Yarının çantasını hazırla", category: "Kişisel", priority: "low" },
  // Gelecek hafta
  { date: "2026-11-24", start: "09:00", title: "Bütçe toplantısı" },
  { date: "2026-11-24", start: "19:00", title: "Yoga", category: "Sağlık" },
  { date: "2026-11-25", start: "10:00", title: "Araç muayenesi", category: "Kişisel", color: "slate" },
  { date: "2026-11-27", start: "09:00", title: "Sprint planlama" },
  { date: "2026-11-27", start: "13:00", title: "Diş hekimi", category: "Sağlık" },
  { date: "2026-11-27", start: "20:00", title: "Doğum günü hediyesi", category: "Sosyal" },
  { date: "2026-12-01", start: "10:00", title: "Aylık rapor" },
  { date: "2026-12-03", start: "18:00", title: "Kurs kaydı", category: "Kişisel" },
];

export const ROWS: Row[] = specs.map(row);

export function rowByTitle(title: string) {
  const found = ROWS.find((item) => item.title === title);
  if (!found) throw new Error(`Sentetik görev yok: ${title}`);
  return found;
}

const recurrenceTemplates: Record<string, Row> = {
  [REC_MEDITATION]: {
    id: REC_MEDITATION,
    user_id: USER,
    kind: "weekdays",
    weekdays: [1, 2, 3, 4, 5],
    month_day: null,
    starts_on: "2026-11-02",
    ends_on: null,
    timezone: "Europe/Istanbul",
    title: "Meditasyon",
    description: null,
    category: "Sağlık",
    color: null,
    priority: "medium",
    start_time: "07:30:00",
    end_time: "07:45:00",
    stopped_at: null,
    created_at: "2026-11-01T09:00:00+03:00",
    updated_at: "2026-11-01T09:00:00+03:00",
  },
  [REC_WEEKLY]: {
    id: REC_WEEKLY,
    user_id: USER,
    kind: "weekly",
    weekdays: [7],
    month_day: null,
    starts_on: "2026-11-08",
    ends_on: "2027-03-28",
    timezone: "Europe/Istanbul",
    title: "Haftalık plan gözden geçirme",
    description: null,
    category: "İş",
    color: null,
    priority: "medium",
    start_time: "10:00:00",
    end_time: "11:00:00",
    stopped_at: null,
    created_at: "2026-11-01T09:00:00+03:00",
    updated_at: "2026-11-01T09:00:00+03:00",
  },
};

// Google Takvim etkinlik cevapları (POST /api/integrations/google-calendar/events; çok hesaplı biçim: hesap başına durum
// `accounts`, etkinlik ve takvim `accountId`, takvim `accountEmail`). Hesap kimlikleri ve e-postalar sentetiktir.
export const CALENDAR_ACCOUNT_PERSONAL = { id: "acc00000-0000-4000-8000-00000000000a", email: "denetim.kisisel@example.com" };
// Uzun e-posta: dar ekranda (360-393 px) ayrıntı panelindeki e-posta satırı ve yeniden bağlanma notu taşmasın.
export const CALENDAR_ACCOUNT_WORK = { id: "acc00000-0000-4000-8000-00000000000b", email: "denetim.uzun.is.hesabi.takvimi@sirket-ornegi.example.com" };

type CalendarAccountFake = { id: string; email: string };

const accountState = (account: CalendarAccountFake, extra: Row = {}) => ({
  id: account.id,
  email: account.email,
  status: "active",
  hidden: false,
  partial: false,
  error: null,
  ...extra,
});

const calendarOf = (account: CalendarAccountFake, id: string, name: string, primary = false) => ({
  id,
  name,
  primary,
  accountId: account.id,
  accountEmail: account.email,
});

const PERSONAL_CALENDARS = [
  calendarOf(CALENDAR_ACCOUNT_PERSONAL, "c-kisisel", "Kişisel", true),
  calendarOf(CALENDAR_ACCOUNT_PERSONAL, "c-aile", "Aile ve arkadaşlar ortak takvimi"),
];

const PERSONAL_EVENTS = [
  { id: "e1", calendarId: "c-aile", title: "Ayşe'nin doğum günü", allDay: true, start: { date: TODAY, time: null }, end: { date: TODAY, time: null }, recurring: true },
  {
    id: "e2",
    calendarId: "c-kisisel",
    title: "Diş hekimi kontrolü – Moda Ağız ve Diş Sağlığı Polikliniği",
    allDay: false,
    start: { date: TODAY, time: "14:30" },
    end: { date: TODAY, time: "15:30" },
    location: "Moda Caddesi No: 123 Daire 4, Kadıköy / İstanbul",
    link: "https://calendar.google.com/calendar/event?eid=ZGVuZW1l",
    recurring: false,
  },
  { id: "e3", calendarId: "c-aile", title: "Antalya tatili", allDay: true, start: { date: "2026-11-20", time: null }, end: { date: "2026-11-24", time: null }, recurring: false },
  { id: "e4", calendarId: "c-kisisel", title: "Proje durum toplantısı (Google Meet)", allDay: false, start: { date: "2026-11-18", time: "09:00" }, end: { date: "2026-11-18", time: "09:45" }, recurring: true, tentative: true },
  { id: "e5", calendarId: "c-kisisel", title: "Öğle arası", allDay: false, start: { date: "2026-11-18", time: "13:00" }, end: { date: "2026-11-18", time: "14:00" }, recurring: false },
  { id: "e6", calendarId: "c-aile", title: "Konser", allDay: false, start: { date: "2026-11-25", time: "19:30" }, end: { date: "2026-11-25", time: "22:00" }, recurring: false },
].map((event) => ({ ...event, accountId: CALENDAR_ACCOUNT_PERSONAL.id }));

/** Tek hesap (bugünkü görünüm: panelde e-posta yok). */
export const CALENDAR = {
  enabled: true,
  status: "active",
  accounts: [accountState(CALENDAR_ACCOUNT_PERSONAL)],
  calendars: PERSONAL_CALENDARS,
  events: PERSONAL_EVENTS,
  partial: false,
  truncated: false,
  hidden: false,
};

/**
 * İki hesap: iş hesabının birincil takvimi (adı e-postası) ve kişisel hesapla AYNI kimlikli paylaşılan takvim ("c-aile";
 * iki hesapta ayrı takvim, adları farklı). Ayrıntı panelinde takvim adının altında hesabın e-postası görünür (birincil
 * takvimde ad zaten e-posta olduğu için tekrar edilmez); "Google Takvim'de aç" authuser=<e-posta> taşır.
 */
export const CALENDAR_TWO_ACCOUNTS = {
  enabled: true,
  status: "active",
  accounts: [accountState(CALENDAR_ACCOUNT_PERSONAL), accountState(CALENDAR_ACCOUNT_WORK)],
  calendars: [
    ...PERSONAL_CALENDARS,
    calendarOf(CALENDAR_ACCOUNT_WORK, CALENDAR_ACCOUNT_WORK.email, CALENDAR_ACCOUNT_WORK.email, true),
    calendarOf(CALENDAR_ACCOUNT_WORK, "c-aile", "Aile (iş hesabından görünen)"),
  ],
  events: [
    ...PERSONAL_EVENTS,
    {
      id: "w1",
      accountId: CALENDAR_ACCOUNT_WORK.id,
      calendarId: CALENDAR_ACCOUNT_WORK.email,
      title: "Sprint planlama",
      allDay: false,
      start: { date: TODAY, time: "10:00" },
      end: { date: TODAY, time: "11:00" },
      link: "https://www.google.com/calendar/event?eid=c3ByaW50",
      recurring: true,
    },
    {
      id: "w2",
      accountId: CALENDAR_ACCOUNT_WORK.id,
      calendarId: "c-aile",
      title: "Aile yemeği (iş hesabındaki paylaşılan takvim)",
      allDay: false,
      start: { date: TODAY, time: "19:00" },
      end: { date: TODAY, time: "21:00" },
      link: "https://www.google.com/calendar/event?eid=eWVtZWs",
      recurring: false,
    },
  ],
  partial: false,
  truncated: false,
  hidden: false,
};

/** İki hesap, iş hesabı yenilenmeli: kişisel hesabın etkinlikleri görünür, ajandanın altında iş hesabını adlandıran not. */
export const CALENDAR_PARTIAL_REAUTH = {
  ...CALENDAR,
  accounts: [accountState(CALENDAR_ACCOUNT_PERSONAL), accountState(CALENDAR_ACCOUNT_WORK, { status: "needs_reauth" })],
};

/** Bütün hesaplar yenilenmeli: etkinlik yok, not iki hesabı da adlandırır. */
export const CALENDAR_NEEDS_REAUTH = {
  enabled: true,
  status: "needs_reauth",
  accounts: [accountState(CALENDAR_ACCOUNT_PERSONAL, { status: "needs_reauth" }), accountState(CALENDAR_ACCOUNT_WORK, { status: "needs_reauth" })],
  events: [],
  calendars: [],
  partial: false,
  truncated: false,
  hidden: false,
};

const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: "application/json; charset=utf-8", body: JSON.stringify(body) });

export type DataMode = {
  /** Görev listesi: sentetik satırlar, boş, hata ya da gecikme. */
  tasks?: "synthetic" | "error" | "real";
  /** list_tasks_in_date_range cevabını bu kadar geciktirir (iskelet için). */
  delayMs?: number;
  /**
   * Takvim: sentetik etkinlikler (tek hesap), iki hesap, iki hesaptan biri yenilenmeli, hepsi yenilenmeli ya da gerçek.
   */
  calendar?: "synthetic" | "two_accounts" | "partial_reauth" | "needs_reauth" | "real";
};

/** Okuma cevaplarını değiştirir. Eşleşmeyen her istek route.fallback ile kalkana gider. */
export async function installData(context: BrowserContext, mode: DataMode) {
  const taskMode = mode.tasks ?? "synthetic";
  const calendarMode = mode.calendar ?? "synthetic";

  await context.route("**/rest/v1/rpc/list_tasks_in_date_range*", async (route) => {
    if (taskMode === "real") return route.fallback();
    if (mode.delayMs) await new Promise((resolve) => setTimeout(resolve, mode.delayMs));
    if (taskMode === "error") return json(route, 500, { code: "XX000", message: "denetim: sahte okuma hatası", details: null, hint: null });
    let from = "0000-00-00";
    let to = "9999-99-99";
    try {
      const body = JSON.parse(route.request().postData() || "{}");
      from = body.p_from ?? from;
      to = body.p_to ?? to;
    } catch {
      /* gövde yoksa hepsi */
    }
    const rows = ROWS.filter((item) => String(item.due_date) >= from && String(item.due_date) <= to);
    return json(route, 200, rows);
  });

  if (taskMode === "synthetic") {
    await context.route("**/rest/v1/task_recurrences*", async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      const match = new URL(route.request().url()).searchParams.get("id")?.replace(/^eq\./, "") ?? "";
      const template = recurrenceTemplates[match];
      if (!template) return route.fallback();
      const single = /vnd\.pgrst\.object/.test(route.request().headers()["accept"] ?? "");
      return json(route, 200, single ? template : [template]);
    });

    await context.route("**/rest/v1/rpc/get_task_reminder_settings*", async (route) => {
      let body: Record<string, unknown> = {};
      try {
        body = JSON.parse(route.request().postData() || "{}");
      } catch {
        /* boş */
      }
      const synthetic =
        (typeof body.p_task_id === "string" && body.p_task_id.startsWith("7a5c0000")) ||
        (typeof body.p_recurrence_id === "string" && body.p_recurrence_id.startsWith("7ec00000"));
      if (!synthetic) return route.fallback();
      return json(route, 200, [{ active: true, default_lead: 0, task_lead: null, series_lead: null }]);
    });
  }

  if (calendarMode !== "real") {
    await context.route("**/api/integrations/google-calendar/events", async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      const payloads = {
        synthetic: CALENDAR,
        two_accounts: CALENDAR_TWO_ACCOUNTS,
        partial_reauth: CALENDAR_PARTIAL_REAUTH,
        needs_reauth: CALENDAR_NEEDS_REAUTH,
      } as const;
      return json(route, 200, payloads[calendarMode]);
    });
  }
}
