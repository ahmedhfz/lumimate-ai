// Denetim için UYDURMA okuma cevapları. Gerçek hesapta bugün ve bu ay görev yok; dolu gün, kaçırılan, dünden kalan,
// günü kapat, takvim gibi durumları görebilmek için `list_tasks_in_date_range` ve Google Takvim etkinlik okuması
// `route.fulfill` ile bu verilerle değiştirilir. Hiçbiri sunucuya yazılmaz.

export const TODAY = "2026-11-22";
export const YESTERDAY = "2026-11-21";
export const THREE_DAYS_AGO = "2026-11-19";

/** Öğleden sonra: odak görevi sürüyor, iki görev kaçırılmış, "Kaçırılanlar" hapı görünür. */
export const AFTERNOON = new Date("2026-11-22T14:30:00+03:00");
/** Akşam: "Günü kapat" girişi çıkar (20:00 sonrası, kaçırılan tekrarsız açık görev varken). */
export const EVENING = new Date("2026-11-22T21:15:00+03:00");

type Row = Record<string, unknown>;
let seq = 0;

function row(
  date: string,
  title: string,
  start: string | null,
  end: string | null,
  status: "todo" | "in_progress" | "done",
  category: string,
  color: string | null,
  extra: Row = {},
): Row {
  seq += 1;
  const id = `00000000-0000-4000-8000-${String(seq).padStart(12, "0")}`;
  return {
    id,
    title,
    description: null,
    status,
    priority: "medium",
    due_date: date,
    start_time: start ? `${date}T${start}:00+03:00` : null,
    end_time: end ? `${date}T${end}:00+03:00` : null,
    completed_at: status === "done" ? `${date}T${end ?? start ?? "12:00"}:00+03:00` : null,
    created_at: "2026-11-20T09:00:00+03:00",
    xp_reward: 10,
    category,
    color,
    recurrence_id: null,
    occurrence_date: null,
    recurrence_kind: null,
    recurrence_weekdays: null,
    recurrence_month_day: null,
    recurrence_ends_on: null,
    recurrence_active: null,
    ...extra,
  };
}

const daily = (date: string) => ({
  recurrence_id: "00000000-0000-4000-9000-000000000001",
  occurrence_date: date,
  recurrence_kind: "daily",
  recurrence_active: true,
});

/** Dolu gün (10 görev, kısa ve uzun başlıklar, bir tekrarlı) + önceki günlerden 3 açık görev. */
export const FULL_DAY: Row[] = [
  row(TODAY, "Sabah koşusu", "07:30", "08:00", "done", "Sağlık", "green"),
  row(TODAY, "Ekip toplantısı", "09:00", "10:00", "done", "İş", "blue"),
  row(TODAY, "Muhasebeciye kasım faturalarını ve banka ekstrelerini gönder", "11:00", "11:30", "todo", "İş", "orange"),
  row(TODAY, "İlaç al", "12:30", "12:45", "todo", "Sağlık", "green", daily(TODAY)),
  row(TODAY, "Sunum taslağını bitir ve ekiple paylaş, geri bildirimleri topla", "14:00", "15:30", "in_progress", "İş", "purple", {
    description: "Slayt 4-9 eksik. Grafikler güncel verilerle yenilenecek, son sayfaya iletişim bilgisi eklenecek.",
  }),
  row(TODAY, "Market alışverişi", "16:00", "16:45", "todo", "Ev", "pink"),
  row(TODAY, "Spor salonu: bacak günü", "17:30", "18:30", "todo", "Sağlık", "green"),
  row(TODAY, "Kitap oku", "19:00", "19:30", "todo", "Kişisel", "slate"),
  row(TODAY, "Yarınki müşteri toplantısı için notları ve soru listesini hazırla", "20:30", "21:00", "todo", "İş", "blue"),
  row(TODAY, "Günlük yaz", "22:00", null, "todo", "Kişisel", "purple"),
  row(YESTERDAY, "Diş randevusu al", "10:00", "10:15", "todo", "Sağlık", "green"),
  row(YESTERDAY, "Kargo iadesini yap", "15:00", "15:30", "todo", "Kişisel", "orange"),
  row(THREE_DAYS_AGO, "Vergi beyannamesi için belgeleri topla", "18:00", "19:00", "todo", "İş", "blue"),
];

/** Bütün görevler bitmiş. */
export const ALL_DONE: Row[] = [
  row(TODAY, "Sabah koşusu", "07:30", "08:00", "done", "Sağlık", "green"),
  row(TODAY, "Ekip toplantısı", "09:00", "10:00", "done", "İş", "blue"),
  row(TODAY, "Market alışverişi", "12:00", "12:30", "done", "Ev", "pink"),
];

/** Öğleden sonra: açık görevlerin hepsinin saati geçmiş ("Sırada görev yok" + "Kaçırılanlar"). */
export const ALL_MISSED: Row[] = [
  row(TODAY, "Sabah koşusu", "07:30", "08:00", "done", "Sağlık", "green"),
  row(TODAY, "Muhasebeciye kasım faturalarını ve banka ekstrelerini gönder", "11:00", "11:30", "todo", "İş", "orange"),
  row(TODAY, "Annemi ara", "12:30", "12:45", "todo", "Kişisel", "pink"),
];

// Google Takvim etkinlik cevabı çok hesaplı biçimdedir: hesap başına durum `accounts`, etkinlik ve takvim `accountId`,
// takvim `accountEmail`. Hesap kimlikleri ve e-postalar sentetiktir.
export const CALENDAR_ACCOUNT_PERSONAL = { id: "acc00000-0000-4000-8000-00000000000a", email: "denetim.kisisel@example.com" };
// Uzun e-posta: dar ekranda ayrıntı panelindeki e-posta satırı taşmasın.
export const CALENDAR_ACCOUNT_WORK = { id: "acc00000-0000-4000-8000-00000000000b", email: "denetim.uzun.is.hesabi.takvimi@sirket-ornegi.example.com" };

const accountState = (account: { id: string; email: string }, extra: Row = {}) => ({
  id: account.id,
  email: account.email,
  status: "active",
  hidden: false,
  partial: false,
  error: null,
  ...extra,
});

const ev = (id: string, title: string, start: string | null, end: string | null, extra: Row = {}) => ({
  id,
  accountId: CALENDAR_ACCOUNT_PERSONAL.id,
  calendarId: "primary",
  title,
  allDay: start === null,
  start: { date: TODAY, time: start },
  end: { date: TODAY, time: end },
  recurring: false,
  link: "https://calendar.google.com/calendar/event?eid=denetim",
  ...extra,
});

/** Google Takvim bağlı ve bugün 5 etkinlik (biri tüm gün, biri 14:30'da sürüyor, biri uzun ad ve konumlu). */
export const CALENDAR_ACTIVE = {
  enabled: true,
  status: "active",
  accounts: [accountState(CALENDAR_ACCOUNT_PERSONAL)],
  events: [
    ev("ev-1", "Kasım bütçe kapanışı", null, null),
    ev("ev-2", "Kod incelemesi", "14:00", "15:00"),
    ev("ev-3", "Diş hekimi kontrolü", "15:00", "15:45", { location: "Kadıköy Ağız ve Diş Sağlığı Merkezi, Caferağa Mah. Moda Cad. No: 112" }),
    ev("ev-4", "Proje senkronu (haftalık): tasarım, mobil ve backend ekipleriyle yol haritası gözden geçirme", "17:00", "18:00", {
      calendarId: "work@group.calendar.google.com",
      recurring: true,
    }),
    ev("ev-5", "Akşam yemeği", "20:00", "21:30", { tentative: true }),
  ],
  calendars: [
    { id: "primary", name: "Kişisel", primary: true, accountId: CALENDAR_ACCOUNT_PERSONAL.id, accountEmail: CALENDAR_ACCOUNT_PERSONAL.email },
    {
      id: "work@group.calendar.google.com",
      name: "İş takvimi",
      primary: false,
      accountId: CALENDAR_ACCOUNT_PERSONAL.id,
      accountEmail: CALENDAR_ACCOUNT_PERSONAL.email,
    },
  ],
  partial: false,
  truncated: false,
  hidden: false,
};

/**
 * İki hesap: kişisel hesabın etkinliklerine ek olarak iş hesabının birincil takviminden iki etkinlik (biri 14:30'da
 * sürüyor). "Takvimde" bölümü iki hesabın etkinliklerini birlikte sıralar; ayrıntı panelinde takvim adının altında
 * hesabın e-postası görünür (birincil takvimin adı e-posta olduğu için tekrar edilmez), "Google Takvim'de aç"
 * authuser=<e-posta> taşır. Paylaşılan takvim ("work@group…") iki hesapta da aynı kimlikle durur.
 */
export const CALENDAR_TWO_ACCOUNTS = {
  ...CALENDAR_ACTIVE,
  accounts: [accountState(CALENDAR_ACCOUNT_PERSONAL), accountState(CALENDAR_ACCOUNT_WORK)],
  events: [
    ...CALENDAR_ACTIVE.events,
    ev("w-1", "Müşteri görüşmesi (iş hesabı)", "14:30", "15:15", { accountId: CALENDAR_ACCOUNT_WORK.id, calendarId: "primary" }),
    ev("w-2", "Haftalık rapor", "16:00", "16:30", {
      accountId: CALENDAR_ACCOUNT_WORK.id,
      calendarId: "work@group.calendar.google.com",
      recurring: true,
    }),
  ],
  calendars: [
    ...CALENDAR_ACTIVE.calendars,
    { id: "primary", name: CALENDAR_ACCOUNT_WORK.email, primary: true, accountId: CALENDAR_ACCOUNT_WORK.id, accountEmail: CALENDAR_ACCOUNT_WORK.email },
    {
      id: "work@group.calendar.google.com",
      name: "Ekip takvimi (iş hesabı)",
      primary: false,
      accountId: CALENDAR_ACCOUNT_WORK.id,
      accountEmail: CALENDAR_ACCOUNT_WORK.email,
    },
  ],
};
