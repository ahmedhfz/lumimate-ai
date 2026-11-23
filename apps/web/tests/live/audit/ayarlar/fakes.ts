// Denetimde okuma cevaplarının yerine konan uydurma veriler (gerçek kişisel veri değildir). Biçimler koddan çıkarıldı:
// lib/ai/memory/view.ts, calendar-connection-model.ts, calendar-display-model.ts, calendar-feed-model.ts,
// personal-api-model.ts, weather-location-model.ts, use-ai-usage.ts, lib/push/preferences.ts.

const SECTIONS: { section: string; lines: string[] }[] = [
  {
    section: "İletişim",
    lines: [
      "Kısa ve direkt cevap istiyor; uzun giriş cümlelerinden hoşlanmıyor.",
      "Sabah saatlerinde mesajlara daha geç dönüyor, akşamları daha konuşkan.",
      "Liste yerine tek bir öneriyle başlanmasını tercih ediyor; seçenekleri ancak isterse görmek istiyor.",
    ],
  },
  {
    section: "Hakkımda",
    lines: [
      "Yazılım geliştirici; gün içinde uzun odak blokları var, toplantılar genelde öğleden sonra.",
      "İki kişilik evde yaşıyor, haftada iki gün ofise gidiyor (salı ve perşembe).",
      "Kahramanmaraş'ta büyümüş, şimdi İstanbul Anadolu yakasında oturuyor; hafta sonları ailesini ziyaret etmeyi seviyor ve bu ziyaretler genelde cumartesi sabahı erken başlıyor, pazar akşamı dönüş trafiği yüzünden geç saatlere kayıyor.",
      "Telefonda bildirimleri az tutuyor; yalnız gerçekten gerekli olanları görmek istiyor.",
    ],
  },
  {
    section: "Tercihler",
    lines: [
      "Sabahları odaklı iş yapmayı seviyor.",
      "Görevlerin saatli değil, gün içinde sıralı olmasını tercih ediyor.",
      "Haftalık planı pazar akşamı yapmayı seviyor.",
      "Hatırlatmaların sessiz saatlerde (23:00–07:00) gelmemesini istiyor.",
    ],
  },
  {
    section: "Hedefler",
    lines: [
      "Yıl sonuna kadar haftada en az üç gün 30 dakikalık yürüyüş.",
      "Günde 2 litre su içmek; özellikle öğleden sonra unutuyor.",
      "Kişisel projesini (görev takip uygulaması) mart ayına kadar iki kişinin günlük kullanımına hazır hale getirmek.",
    ],
  },
  {
    section: "Rutinler",
    lines: [
      "07:30 kalkış, 08:15 kahvaltı, 09:00 iş başlangıcı.",
      "Öğle yemeğinden sonra 15 dakikalık kısa yürüyüş.",
      "Akşam 22:30'dan sonra ekran süresini azaltmaya çalışıyor.",
    ],
  },
  {
    section: "Kaçınılacaklar",
    lines: [
      "Sabah 10'dan önce toplantı önermemek.",
      "Aynı gün içinde üçten fazla büyük görev planlamamak; fazla olunca hiçbirine başlamıyor.",
    ],
  },
  {
    section: "Beslenme",
    lines: [
      "Laktoz hassasiyeti var; sütlü tatlılarda dikkatli.",
      "Akşam yemeğini 20:00'den önce yemeyi hedefliyor.",
      "Kahvaltıda yumurta ve peynir tercih ediyor, öğlen çoğunlukla dışarıda yiyor.",
    ],
  },
  {
    section: "Sağlık",
    lines: ["Bel ağrısı için oturma molası hatırlatmaları işine yarıyor.", "Haftada bir gün tam dinlenme günü istiyor."],
  },
  {
    section: "Kişiler",
    lines: [
      "Annesiyle her pazar akşamı telefonda konuşuyor.",
      "Ekip arkadaşı Deniz ile perşembe günleri ortak kod incelemesi yapıyorlar.",
    ],
  },
];

function memoryContent(sections: typeof SECTIONS) {
  return sections.map((group) => `## ${group.section}\n${group.lines.map((line) => `- ${line}`).join("\n")}`).join("\n\n");
}

export function fakeMemory(overrides: Partial<{ enabled: boolean; needsMigration: boolean; empty: boolean }> = {}) {
  const sections = overrides.empty ? [] : SECTIONS;
  const content = memoryContent(sections);
  return {
    memory: {
      content,
      sections,
      lineCount: sections.reduce((total, group) => total + group.lines.length, 0),
      length: content.length,
      softLimit: 4000,
      hardLimit: 6000,
      version: 14,
      enabled: overrides.enabled ?? true,
      needsMigration: overrides.needsMigration ?? false,
      updatedAt: "2026-11-21T19:42:00.000Z",
    },
  };
}

export function fakeMemoryVersions() {
  const at = (day: number, hour: number) => `2026-11-${String(day).padStart(2, "0")}T${String(hour).padStart(2, "0")}:12:00.000Z`;
  return {
    versions: [
      {
        version: 14,
        source: "chat",
        createdAt: at(21, 19),
        changes: [
          { kind: "add", section: "Beslenme", before: null, after: "Kahvaltıda yumurta ve peynir tercih ediyor, öğlen çoğunlukla dışarıda yiyor." },
          { kind: "replace", section: "Rutinler", before: "07:00 kalkış", after: "07:30 kalkış, 08:15 kahvaltı, 09:00 iş başlangıcı." },
        ],
      },
      {
        version: 13,
        source: "explicit_command",
        createdAt: at(20, 21),
        changes: [{ kind: "add", section: "Kişiler", before: null, after: "Ekip arkadaşı Deniz ile perşembe günleri ortak kod incelemesi yapıyorlar." }],
      },
      {
        version: 12,
        source: "settings",
        createdAt: at(19, 8),
        changes: [
          { kind: "delete", section: "Tercihler", before: "Bildirimleri hiç istemiyor.", after: null },
          { kind: "add", section: "Tercihler", before: null, after: "Hatırlatmaların sessiz saatlerde (23:00–07:00) gelmemesini istiyor." },
          { kind: "add", section: "Hedefler", before: null, after: "Günde 2 litre su içmek; özellikle öğleden sonra unutuyor." },
          { kind: "add", section: "Sağlık", before: null, after: "Haftada bir gün tam dinlenme günü istiyor." },
          { kind: "add", section: "Sağlık", before: null, after: "Bel ağrısı için oturma molası hatırlatmaları işine yarıyor." },
        ],
      },
      {
        version: 11,
        source: "undo",
        createdAt: at(18, 22),
        changes: [{ kind: "delete", section: "Hakkımda", before: "Kedisi var.", after: null }],
      },
      {
        version: 10,
        source: "chat",
        createdAt: at(17, 13),
        changes: [
          {
            kind: "add",
            section: "Hakkımda",
            before: null,
            after:
              "Kahramanmaraş'ta büyümüş, şimdi İstanbul Anadolu yakasında oturuyor; hafta sonları ailesini ziyaret etmeyi seviyor ve bu ziyaretler genelde cumartesi sabahı erken başlıyor, pazar akşamı dönüş trafiği yüzünden geç saatlere kayıyor.",
          },
        ],
      },
      { version: 9, source: "restore", createdAt: at(15, 9), changes: [] },
      {
        version: 8,
        source: "migration",
        createdAt: at(12, 10),
        changes: [{ kind: "add", section: "İletişim", before: null, after: "Kısa ve direkt cevap istiyor; uzun giriş cümlelerinden hoşlanmıyor." }],
      },
    ],
  };
}

export const LONG_EMAIL = "ahmet.hafizoglu.cok.uzun.bir.eposta.adresi.denemesi@ornek-uzun-alan-adi.com.tr";
export const LONG_NAME = "Ahmet Hafızoğlu Karadenizlioğulları Uzunsoyadlı";

export function fakeProfileRow() {
  return { display_name: LONG_NAME, avatar_url: null, total_xp: 1240, current_rank_id: null };
}

export function fakeCalendarConnection(status: "active" | "needs_reauth") {
  return status === "active"
    ? { enabled: true, status: "active", email: "cok.uzun.bir.google.hesabi.adresi.ornegi@gmail.com", lastError: null }
    : { enabled: true, status: "needs_reauth", email: null, lastError: "invalid_grant" };
}

export function fakeCalendarList() {
  const names: [string, boolean, boolean][] = [
    ["cok.uzun.bir.google.hesabi.adresi.ornegi@gmail.com", true, true],
    ["İş", false, true],
    ["Türkiye'deki Tatiller", false, true],
    ["Doğum günleri", false, false],
    ["Spor salonu antrenman programı ve beslenme takibi (paylaşılan)", false, true],
    ["Ailecek ortak takvim — okul, veli toplantıları ve servis saatleri", false, false],
    ["Kişisel", false, false],
    ["Yan proje: LumiMate sürüm planı ve yayın takvimi", false, false],
    ["Fatura ödemeleri", false, false],
    ["Haftalık", false, false],
    ["Abonelikler ve yenileme tarihleri (otomatik eklenen)", false, false],
    ["Okuma listesi", false, false],
  ];
  return {
    enabled: true,
    status: "active",
    calendars: names.map(([name, primary, shown], index) => ({ id: `cal-${index}`, name, primary, shown })),
    selection: ["cal-0", "cal-1", "cal-2", "cal-4"],
  };
}

export function fakeCalendarFeed() {
  return [{ token_prefix: "abcd1234", created_at: "2026-10-02T09:00:00.000Z", last_fetched_at: "2026-11-22T06:40:00.000Z" }];
}

export function fakePersonalApiKeys() {
  return [
    { id: "k1", name: "Telefonum (Redmi Note 13 Pro) ana ekran", key_prefix: "lmk_ab12", created_at: "2026-09-14T10:00:00.000Z", last_used_at: "2026-11-22T07:05:00.000Z", revoked_at: null },
    { id: "k2", name: "Tasker", key_prefix: "lmk_cd34", created_at: "2026-10-01T10:00:00.000Z", last_used_at: null, revoked_at: null },
    { id: "k3", name: "Eski tablet kısayolu", key_prefix: "lmk_ef56", created_at: "2026-06-01T10:00:00.000Z", last_used_at: "2026-07-01T10:00:00.000Z", revoked_at: "2026-08-01T10:00:00.000Z" },
  ];
}

export function fakeWeatherLocation() {
  return {
    location: {
      id: 744473,
      name: "Mustafakemalpaşa",
      region: "Bursa",
      countryCode: "TR",
      country: "Türkiye",
      label: "Mustafakemalpaşa, Bursa, Türkiye",
    },
  };
}

export function fakeUsage(remaining: number) {
  return { usage: { limit: 5, used: 5 - remaining, remaining, resetsAt: "2026-11-22T21:00:00.000Z" } };
}

/** Bütün türler açık, ayrıntı satırları görünür; su saatlerinden biri sessiz saate düşer (uyarı da görünsün). */
export function fakeNotificationRow() {
  return [
    {
      task_reminders: true,
      task_lead_minutes: 10,
      task_repeat: true,
      task_repeat_minutes: 15,
      streak_warning: true,
      day_close: true,
      streak_warning_time: "21:00:00",
      daily_summary: true,
      daily_summary_time: "08:00:00",
      weekly_review: true,
      weekly_review_time: "20:00:00",
      water_reminder: true,
      water_reminder_times: ["07:00:00", "09:00:00", "11:00:00", "15:00:00", "19:00:00", "21:00:00"],
      meal_reminder: true,
      meal_breakfast_time: "09:30:00",
      meal_lunch_time: "13:00:00",
      meal_dinner_time: null,
      quiet_hours: true,
      quiet_start: "22:30:00",
      quiet_end: "07:30:00",
    },
  ];
}
