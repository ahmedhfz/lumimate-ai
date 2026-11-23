// Asistan denetimi için SAHTE sohbet verisi (GET /api/ai/chat cevabı biçiminde). Gerçek hesabın sohbetlerinde eylem
// kartı, kaynak ve bellek kartı olmadığı için bu türler yalnız sahte veriyle görüntülenir; ekran görüntüleri raporda
// "sahte cevapla üretildi" diye işaretlenir. Kişisel veri yoktur.

export function todayKey() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
}

function dayKey(offset: number) {
  const date = new Date(Date.now() + offset * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(date);
}

const iso = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();

export const FAKE_THREAD_ID = "audit-cards";
export const FAKE_FAIL_THREAD_ID = "audit-failed";

export function fakeThreads() {
  const today = todayKey();
  const make = (id: string, title: string, date: string, minutes: number) => ({
    id,
    title,
    threadDate: date,
    createdAt: iso(-minutes * 60_000),
    updatedAt: iso(-minutes * 60_000 + 30_000),
  });
  return [
    make(FAKE_THREAD_ID, "Hafta planı, diş randevusu ve konser için uzun bir sohbet adı", today, 30),
    make(FAKE_FAIL_THREAD_ID, "Yanıtı gelmeyen soru", today, 90),
    make("audit-t3", "Su takibi", today, 200),
    make("audit-t4", "Akşam yemeği için hızlı tarif önerileri ve alışveriş listesi", dayKey(-1), 60),
    make("audit-t5", "Toplantı notları", dayKey(-1), 300),
    make("audit-t6", "Spor programı", dayKey(-2), 100),
    make("audit-t7", "Kitap önerisi", dayKey(-3), 100),
    make("audit-t8", "Bütçe", dayKey(-5), 100),
    make("audit-t9", "Doğum günü hediyesi fikirleri (anneme, 60 yaş)", dayKey(-8), 100),
    make("audit-t10", "Tatil planı", dayKey(-12), 100),
    make("audit-t11", "Uyku düzeni", dayKey(-20), 100),
    make("audit-t12", "Yeni sohbet", dayKey(-31), 100),
  ];
}

const LONG_REPLY = [
  "Bu hafta için **sakin bir plan** hazırladım. Önce sabit işleri yerleştirdim, sonra aralara nefes aldıracak boşluklar bıraktım:",
  "",
  "1. **Pazartesi** 09:30 ekip toplantısı, öğleden sonra raporun ilk taslağı",
  "2. **Salı** sabah derin çalışma bloğu (2 saat), akşam alışveriş",
  "3. **Çarşamba** 18:00 spor salonu; öncesinde hafif bir ara öğün",
  "4. **Perşembe** raporun gözden geçirilmesi, faturaların ödenmesi",
  "5. **Cuma** 15:00'e kadar rapor teslimi, sonrası serbest",
  "",
  "- Her gün en az 2 litre su hedefi",
  "- Akşam 23:00'ten sonra ekran yok",
  "- Hafta sonu için tek bir büyük iş seç, gerisini bırak",
  "",
  "| Gün | Odak | Süre |",
  "|---|---|---|",
  "| Pazartesi | Toplantı + taslak | 3 sa |",
  "| Cuma | Teslim | 2 sa |",
  "",
  "Kod örneği istersen şöyle bir kısayol kullanabilirsin: `npm run build && npm run start` ya da",
  "```",
  "const plan = gunler.map((gun) => ({ gun, odak: secOdak(gun), sureSaat: hesaplaSure(gun) }));",
  "```",
  "Ayrıntılı rehber: https://www.ornek-uzun-alan-adi-kismi.com.tr/yardim/haftalik-planlama/rehber?kaynak=lumi&dil=tr&sayfa=2",
  "Çokuzunbirkelimeboşluksuzyazılmışhiçkırılmayanbirifadeörneğitaşmayıdenemekiçin.",
].join("\n");

const LONG_USER = [
  "Bu hafta çok yoğunum. Pazartesi sabah toplantı var, çarşamba spora gitmek istiyorum, cuma da rapor teslimi.",
  "Ayrıca annemin doğum günü yaklaşıyor, hediye bakmam lazım ve evde tadilat ustası gelecek, onu da bir güne sığdırmalıyım.",
  "Bir de su içmeyi sürekli unutuyorum. Bana gerçekçi bir plan çıkarır mısın?",
].join("\n");

function action(partial: Record<string, unknown>) {
  return {
    tool: "add_task",
    domain: "tasks",
    risk: "direct",
    status: "applied",
    lines: [],
    warnings: [],
    undoable: false,
    ...partial,
  };
}

export function fakeCardsMessages() {
  const t = (offsetMin: number) => iso(-offsetMin * 60_000);
  return [
    { id: "m1", role: "user", content: LONG_USER, createdAt: t(30) },
    { id: "m2", role: "assistant", content: LONG_REPLY, createdAt: t(29) },
    { id: "m3", role: "user", content: "Yarın 10'a diş randevusu ekle, 2 bardak su yaz.", createdAt: t(28) },
    {
      id: "m4",
      role: "assistant",
      content: "Ekledim. Randevuyu yarın sabaha koydum, suyu da bugüne yazdım.",
      createdAt: t(27),
      actions: [
        action({
          id: "a1",
          title: "Görev eklendi: Diş randevusu",
          lines: ["Yarın 10:00", "Öncelik: orta", "Kategori: Sağlık"],
          undoable: true,
          undoExpiresAt: iso(3_600_000),
        }),
        action({
          id: "a2",
          tool: "log_water",
          domain: "nutrition",
          title: "Su yazıldı: 2 bardak (500 ml)",
          lines: ["Bugün toplam 1.250 ml", "Hedef 2.000 ml"],
          resultSummary: true,
          undoable: true,
          undoExpiresAt: iso(3_600_000),
        }),
        action({
          id: "a2b",
          tool: "add_meal",
          domain: "nutrition",
          title: "Öğün eklendi: Öğle yemeği · Mercimek çorbası, bulgur pilavı, cacık ve bir dilim tam buğday ekmeği",
          lines: ["Mercimek çorbası (1 kase) · 180 kcal", "Bulgur pilavı (1 porsiyon) · 220 kcal", "Cacık (1 kase) · 90 kcal"],
          warnings: ["Ekmeğin miktarı belirsizdi; 1 dilim sayıldı."],
          resultSummary: true,
          undoable: true,
          undoExpiresAt: iso(3_600_000),
        }),
      ],
    },
    { id: "m5", role: "user", content: "Toplantıyı takvime de ekle ve Ayşe'ye WhatsApp'tan haber ver.", createdAt: t(26) },
    {
      id: "m6",
      role: "assistant",
      content: "Takvim etkinliğini onayına bıraktım. WhatsApp mesajının taslağı hazır; göndermek sende.",
      createdAt: t(25),
      actions: [
        action({
          id: "a3",
          tool: "create_calendar_event",
          domain: "calendar",
          risk: "approval",
          status: "pending",
          title: "Google Takvim'e etkinlik ekle: Haftalık ekip toplantısı (Pazartesi)",
          lines: ["Pazartesi 24 Kasım · 09:30 – 10:30", "Takvim: İş", "Konum: Merkez ofis, 3. kat toplantı odası"],
          diff: [
            { label: "Başlık", before: "Toplantı", after: "Haftalık ekip toplantısı" },
            { label: "Saat", before: "09:00", after: "09:30" },
          ],
          warnings: ["Takvimdeki bir etkinlik okunduğu için onayın isteniyor.", "Bu etkinliğe 4 katılımcı davetli; onlara bildirim gider."],
          expiresAt: iso(3_600_000),
        }),
        action({
          id: "a4",
          tool: "draft_whatsapp",
          domain: "messaging",
          risk: "direct",
          status: "applied",
          title: "WhatsApp taslağı: Ayşe",
          lines: ["Alıcı: +90 532 000 00 00"],
          clientLink: {
            kind: "whatsapp",
            phone: "905320000000",
            text: "Merhaba Ayşe,\nPazartesi 09:30'daki toplantıyı takvime ekledim.\nOdada projeksiyon olacak; sunumu getirir misin?\nGörüşmek üzere!",
          },
        }),
        action({
          id: "a5",
          tool: "update_calendar_event",
          domain: "calendar",
          risk: "approval",
          status: "failed",
          title: "Google Takvim etkinliğini güncelle: Spor",
          errorCode: "calendar_reauth",
        }),
      ],
    },
    { id: "m7", role: "user", content: "Önceki öneriler", createdAt: t(24) },
    {
      id: "m8",
      role: "assistant",
      content: "Bunları da kapattım.",
      createdAt: t(23),
      actions: [
        action({ id: "a6", risk: "approval", status: "rejected", title: "Görevi sil: Eski alışveriş listesi" }),
        action({ id: "a7", risk: "approval", status: "pending", title: "Görevi taşı: Fatura ödemesi", expiresAt: iso(-60_000) }),
        action({ id: "a8", status: "undone", title: "Görev eklendi: Kuru temizleme" }),
      ],
    },
    { id: "m9", role: "user", content: "Bu hafta İzmir'de hava nasıl, hafta sonu konser var mı?", createdAt: t(22) },
    {
      id: "m10",
      role: "assistant",
      content: "Hafta sonu İzmir'de hava güneşli ve 18 °C civarında görünüyor. Cumartesi akşamı Kültürpark'ta açık hava konseri var.",
      createdAt: t(21),
      sources: [
        { url: "https://www.ornek-hava.com/izmir/haftalik", title: "İzmir 7 günlük hava durumu tahmini · Ornek Hava" },
        {
          url: "https://etkinlik.ornek.org/izmir/konser/kulturpark-acik-hava-cumartesi-aksam",
          title:
            "Kültürpark Açık Hava Tiyatrosu'nda cumartesi akşamı caz ve klasik müzik konseri: bilet bilgisi, saatler ve ulaşım rehberi",
        },
        { url: "https://izmir.ornek.gov.tr/duyurular", title: "Duyurular" },
        { url: "https://cok-uzun-bir-alt-alan-adi-ornegi.haber.ornek.com.tr/a", title: "" },
      ],
    },
    { id: "m11", role: "user", content: "Bunu hatırla: Kahveyi sütsüz içerim.", createdAt: t(20) },
    {
      id: "m12",
      role: "assistant",
      content: "Tamam, belleğe yazdım.",
      createdAt: t(19),
      memoryReply: true,
      memoryAction: { routeType: "memory_remember", status: "completed", content: "Kahveyi sütsüz içiyor." },
    },
    { id: "m13", role: "user", content: "Spor saatimi değiştirdim, artık akşam 19:00'da gidiyorum.", createdAt: t(18) },
    {
      id: "m14",
      role: "assistant",
      content: "Not aldım, bundan sonra planlarken buna göre yerleştiririm.",
      createdAt: t(17),
      actions: [
        action({
          id: "a9",
          tool: "update_memory",
          domain: "memory",
          title: "Bellek güncellendi",
          diff: [
            { label: "Rutinler", before: null, after: "Spora haftada üç gün akşam 19:00'da gidiyor." },
            { label: "Rutinler", before: "Spora sabah 07:00'de gidiyor.", after: "Spora akşam 19:00'da gidiyor; sabahları yürüyüş yapıyor." },
            { label: "Tercihler", before: "Kahveyi sütlü içiyor.", after: null },
          ],
          undoable: true,
          undoExpiresAt: iso(3_600_000),
        }),
      ],
    },
    { id: "m15", role: "user", content: "Teşekkürler!", createdAt: t(2) },
    {
      id: "m16",
      role: "assistant",
      content: "Rica ederim. Yarın sabah ilk iş olarak diş randevunu hatırlatırım; akşam da kısa bir gün özeti yaparız.",
      createdAt: t(1),
    },
  ];
}

export function fakeFailedMessages() {
  return [
    { id: "f1", role: "user", content: "Bugün için kısa bir plan yapalım.", createdAt: iso(-40 * 60_000) },
    {
      id: "f2",
      role: "assistant",
      content: "Elbette. Bugün üç işin var; en önemlisi saat 14:00'teki görüşme.",
      createdAt: iso(-39 * 60_000),
    },
    {
      id: "f3",
      role: "user",
      content: "Görüşmeden önce hazırlık için ne kadar zaman ayırmalıyım ve hangi notları almalıyım?",
      createdAt: iso(-20 * 60_000),
    },
  ];
}

/** GET /api/ai/chat sahte cevabı: varsayılan sohbet `defaultThread`, threadId verilirse o. */
export function fakeHistory(defaultThread: string) {
  return (url: URL) => {
    const threadId = url.searchParams.get("threadId") ?? defaultThread;
    const threads = fakeThreads();
    const thread = threads.find((item) => item.id === threadId) ?? threads[0];
    const messages =
      thread.id === FAKE_THREAD_ID
        ? fakeCardsMessages()
        : thread.id === FAKE_FAIL_THREAD_ID
          ? fakeFailedMessages()
          : [
              { id: `${thread.id}-u`, role: "user", content: "Kısa bir soru.", createdAt: iso(-3_600_000) },
              { id: `${thread.id}-a`, role: "assistant", content: "Kısa bir cevap.", createdAt: iso(-3_590_000) },
            ];
    return {
      body: {
        threadId: thread.id,
        selectedDate: thread.threadDate,
        threads,
        messages,
        ...(thread.id === FAKE_FAIL_THREAD_ID ? { replyFailure: { retryable: true } } : {}),
      },
    };
  };
}

export const USAGE = {
  low: { limit: 5, used: 4, remaining: 1, resetsAt: iso(3 * 3_600_000) },
  out: { limit: 5, used: 5, remaining: 0, resetsAt: iso(3 * 3_600_000) },
};
