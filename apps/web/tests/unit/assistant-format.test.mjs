import assert from "node:assert/strict";
import test from "node:test";

import {
  CHAT_MESSAGE_MAX_LENGTH,
  DEFAULT_THREAD_LABEL,
  buildGreeting,
  canRegenerateReply,
  composerSendBlock,
  formatThreadTime,
  groupThreadsByDate,
  threadLabel,
  toMemoryAction,
  upsertThreadInOrder,
  buildQuickPrompts,
  filterThreadsByQuery,
  usageLabel,
  usageLevel,
} from "../../components/assistant/chat-format.ts";

const TONES = ["friend", "life_coach", "calm_supporter", "direct_assistant"];

const OPEN = { total: 6, done: 2, next: { title: "Q4 sunumunu bitir", time: "10:00" } };

function greet(tone, tasks, overrides = {}) {
  return buildGreeting({ kind: "greet", tone, name: "Emre", hello: "Günaydın", tasks, ...overrides });
}

test("açık görevli gün: dört ton dört ayrı karşılama (P2 toneText.greet)", () => {
  assert.equal(
    greet("friend", OPEN),
    "Günaydın Emre! Bugün 6 görevin var, 2 tanesini çoktan bitirdin. Sırada Q4 sunumunu bitir var, saat 10:00.",
  );
  assert.equal(
    greet("life_coach", OPEN),
    "Günaydın Emre. Bugün 6 görevin var, 2 tanesi tamam. Günün ana hedefi: Q4 sunumunu bitir, 10:00.",
  );
  assert.equal(
    greet("calm_supporter", OPEN),
    "Günaydın Emre! Bugün 6 görevin var, 2 tanesini bitirdin. Sıradaki: Q4 sunumunu bitir, 10:00.",
  );
  assert.equal(greet("direct_assistant", OPEN), "Emre, bugün 6 görev var, 2 tanesi bitti. Sıradaki: Q4 sunumunu bitir, 10:00.");

  const texts = new Set(TONES.map((tone) => greet(tone, OPEN)));
  assert.equal(texts.size, TONES.length);
});

test("açık gün: hiç bitmemişse sayı cümlesi kısalır, saat yoksa yazılmaz, başlık sonundaki noktalama atılır", () => {
  const tasks = { total: 3, done: 0, next: { title: "Market alışverişi.", time: null } };
  assert.equal(greet("friend", tasks), "Günaydın Emre! Bugün 3 görevin var. Sırada Market alışverişi var.");
  assert.equal(greet("life_coach", tasks), "Günaydın Emre. Bugün 3 görevin var. Günün ana hedefi: Market alışverişi.");
  assert.equal(greet("calm_supporter", tasks), "Günaydın Emre! Bugün 3 görevin var. Sıradaki: Market alışverişi.");
  assert.equal(greet("direct_assistant", tasks), "Emre, bugün 3 görev var. Sıradaki: Market alışverişi.");
});

test("tek görevli açık gün", () => {
  const tasks = { total: 1, done: 0, next: { title: "Koşu", time: "07:30" } };
  assert.equal(greet("calm_supporter", tasks), "Günaydın Emre! Bugün 1 görevin var. Sıradaki: Koşu, 07:30.");
});

test("görevsiz gün: tondan bağımsız özet + tona göre kapanış", () => {
  const none = { total: 0, done: 0, next: null };
  assert.equal(greet("friend", none), "Günaydın Emre! Bugün için planlı görevin yok. Aklında ne var?");
  assert.equal(
    greet("life_coach", none),
    "Günaydın Emre. Bugün için planlı görevin yok. Günün hedefini birlikte belirleyelim mi?",
  );
  assert.equal(
    greet("calm_supporter", none),
    "Günaydın Emre! Bugün için planlı görevin yok. Acele etmeden aklındakini anlat.",
  );
  assert.equal(greet("direct_assistant", none), "Emre, bugün için planlı görevin yok. Ne yapalım?");
});

test("hepsi bitmiş gün: tek ve çok görev", () => {
  assert.equal(
    greet("friend", { total: 4, done: 4, next: null }),
    "Günaydın Emre! Bugünkü 4 görevin hepsi tamam. Harika gidiyorsun.",
  );
  assert.equal(
    greet("calm_supporter", { total: 1, done: 1, next: null }),
    "Günaydın Emre! Bugünkü görevini bitirdin. Biraz dinlenmeyi hak ettin.",
  );
  // Direkt tonda bitmiş günün kapanışı yok.
  assert.equal(greet("direct_assistant", { total: 2, done: 2, next: null }), "Emre, bugünkü 2 görevin hepsi tamam.");
});

test("görevler bilinmiyorsa (yüklenmedi) görev özeti yazılmaz, P3 welcome kapanışı", () => {
  assert.equal(greet("friend", null), "Günaydın Emre! Bugün neyi birlikte hafifletelim?");
  assert.equal(greet("direct_assistant", null), "Emre, görev, plan ya da öğün: ne lazım?");
});

test("ad yoksa selam ve direkt ton adsız kurulur", () => {
  assert.equal(greet("friend", OPEN, { name: "" }).startsWith("Günaydın! Bugün 6 görevin var"), true);
  assert.equal(greet("life_coach", null, { name: "" }), "Günaydın. Bugün hangi hedefine bir adım yaklaşmak istersin?");
  assert.equal(greet("direct_assistant", OPEN, { name: "" }), "Bugün 6 görev var, 2 tanesi bitti. Sıradaki: Q4 sunumunu bitir, 10:00.");
});

test("yeni sohbet karşılaması (fresh) tona göre; görev bilgisi kullanılmaz", () => {
  const fresh = (tone, name = "Emre") => buildGreeting({ kind: "fresh", tone, name, hello: "Günaydın", tasks: OPEN });
  assert.equal(fresh("friend"), "Selam Emre! Yeni bir sayfa açtık. Aklında ne var?");
  assert.equal(fresh("life_coach"), "Yeni sohbet hazır, Emre. Bugün neyi netleştirmek istiyorsun?");
  assert.equal(fresh("calm_supporter"), "Buradayım Emre. Acele etmeden anlat; birlikte bakalım.");
  assert.equal(fresh("direct_assistant"), "Yeni sohbet. Ne yapalım?");
  assert.equal(fresh("friend", ""), "Selam! Yeni bir sayfa açtık. Aklında ne var?");
});

test("toMemoryAction: yalnız tamamlanmış hatırla/unut ve boş olmayan içerik", () => {
  assert.deepEqual(toMemoryAction({ routeType: "memory_remember", status: "completed", content: "  Sabah koşarım " }), {
    label: "Bellek güncellendi",
    content: "Sabah koşarım",
    kind: "remember",
  });
  assert.deepEqual(toMemoryAction({ routeType: "memory_forget", status: "completed", content: "Kahve" }), {
    label: "Bellek güncellendi",
    content: "Kahve",
    kind: "forget",
  });
  assert.equal(toMemoryAction({ routeType: "memory_remember", status: "failed", content: "x" }), undefined);
  assert.equal(toMemoryAction({ routeType: "memory_remember", status: "completed", content: "   " }), undefined);
  assert.equal(toMemoryAction({ routeType: "memory_remember", status: "completed", content: null }), undefined);
  assert.equal(toMemoryAction({ routeType: "chat", status: "completed", content: "x" }), undefined);
  assert.equal(toMemoryAction(undefined), undefined);
});

test("canRegenerateReply: eylem kartlı, bellek ve akan cevapta 'Yeniden yanıtla' yok", () => {
  const reply = { id: "m1", role: "assistant", content: "Tamam." };
  assert.equal(canRegenerateReply(reply), true);
  assert.equal(canRegenerateReply({ ...reply, actions: [] }), true);
  assert.equal(
    canRegenerateReply({ ...reply, actions: [{ id: "a1", status: "applied", title: "Görev ekle: Raporu bitir" }] }),
    false,
  );
  assert.equal(canRegenerateReply({ ...reply, memoryReply: true }), false);
  assert.equal(canRegenerateReply({ ...reply, streaming: true }), false);
  assert.equal(canRegenerateReply({ ...reply, role: "user" }), false);
});

test("groupThreadsByDate: sunucu sırası (yeniden eskiye) grup ve grup içi korunur", () => {
  const threads = [
    { id: "a", title: "A", threadDate: "2026-10-22", createdAt: "", updatedAt: "" },
    { id: "b", title: "B", threadDate: "2026-10-22", createdAt: "", updatedAt: "" },
    { id: "c", title: "C", threadDate: "2026-10-21", createdAt: "", updatedAt: "" },
    { id: "d", title: "D", threadDate: "2026-10-18", createdAt: "", updatedAt: "" },
  ];
  const groups = groupThreadsByDate(threads, (date) => `etiket ${date}`);
  assert.deepEqual(
    groups.map((group) => [group.date, group.label, group.threads.map((thread) => thread.id)]),
    [
      ["2026-10-22", "etiket 2026-10-22", ["a", "b"]],
      ["2026-10-21", "etiket 2026-10-21", ["c"]],
      ["2026-10-18", "etiket 2026-10-18", ["d"]],
    ],
  );
  assert.deepEqual(groupThreadsByDate([], () => ""), []);
});

test("upsertThreadInOrder: liste sunucu sırasında kalır, tarih grupları kronolojik", () => {
  const today = { id: "t", title: "Bugün", threadDate: "2026-10-23", createdAt: "2026-10-23T06:05:00.000+00:00", updatedAt: "" };
  const yesterday = { id: "y", title: "Dün", threadDate: "2026-10-22", createdAt: "2026-10-22T18:30:00+00:00", updatedAt: "" };
  const older = { id: "o", title: "Eski", threadDate: "2026-10-20", createdAt: "2026-10-20T14:20:00+00:00", updatedAt: "" };
  const threads = [today, yesterday, older];

  // Dünkü sohbete mesaj: yerinde güncellenir (başa taşınmaz), girdi dizisi değişmez.
  const touched = upsertThreadInOrder(threads, { ...yesterday, title: "Dün (yeni başlık)", updatedAt: "2026-10-23T09:00:00Z" });
  assert.deepEqual(touched.map((thread) => thread.id), ["t", "y", "o"]);
  assert.equal(touched[1].title, "Dün (yeni başlık)");
  assert.deepEqual(threads.map((thread) => thread.id), ["t", "y", "o"]);
  assert.deepEqual(
    groupThreadsByDate(touched, (date) => date).map((group) => group.date),
    ["2026-10-23", "2026-10-22", "2026-10-20"],
  );

  // Bugün açılan yeni sohbet: bugünün en yenisi olarak en başa.
  const fresh = { id: "n", title: null, threadDate: "2026-10-23", createdAt: "2026-10-23T09:30:00.5+00:00", updatedAt: "" };
  assert.deepEqual(upsertThreadInOrder(threads, fresh).map((thread) => thread.id), ["n", "t", "y", "o"]);

  // Eski bir tarihe düşen yeni sohbet kendi tarihinin yerine girer.
  const past = { id: "p", title: "Geçmiş", threadDate: "2026-10-21", createdAt: "2026-10-23T09:40:00Z", updatedAt: "" };
  assert.deepEqual(upsertThreadInOrder(threads, past).map((thread) => thread.id), ["t", "y", "p", "o"]);
});

test("threadLabel ve formatThreadTime", () => {
  assert.equal(threadLabel({ title: "  Haftalık plan " }), "Haftalık plan");
  assert.equal(threadLabel({ title: "   " }), DEFAULT_THREAD_LABEL);
  assert.equal(threadLabel(null), DEFAULT_THREAD_LABEL);
  // Europe/Istanbul (UTC+3).
  assert.equal(formatThreadTime("2026-10-22T11:05:00Z"), "14:05");
  assert.equal(formatThreadTime("geçersiz"), "");
});

test("mesaj sınırı sunucuyla aynı (lib/ai/today-assistant.ts MAX_USER_MESSAGE_LENGTH)", async () => {
  const { MAX_USER_MESSAGE_LENGTH } = await import("../../lib/ai/today-assistant.ts");
  const { readFile } = await import("node:fs/promises");
  const route = await readFile(new URL("../../app/api/ai/chat/route.ts", import.meta.url), "utf8");
  assert.match(route, /\.slice\(0, MAX_USER_MESSAGE_LENGTH\)/, "route yeni mesajı ortak sınırla kesmeli");
  assert.equal(CHAT_MESSAGE_MAX_LENGTH, MAX_USER_MESSAGE_LENGTH);
});

test("upsertThreadInOrder: sunucunun varsayılan adı listedeki türetilmiş adı ezmez", () => {
  const thread = { id: "t", title: "Odak planı", threadDate: "2026-10-23", createdAt: "2026-10-23T06:05:00Z", updatedAt: "" };
  const fromServer = { ...thread, title: "Yeni sohbet", updatedAt: "2026-10-23T09:00:00Z" };
  const [kept] = upsertThreadInOrder([thread], fromServer);
  assert.equal(kept.title, "Odak planı");
  assert.equal(kept.updatedAt, "2026-10-23T09:00:00Z");

  // Kullanıcının verdiği yeni ad yazılır.
  assert.equal(upsertThreadInOrder([thread], { ...thread, title: "Haftalık plan" })[0].title, "Haftalık plan");
});

test("filterThreadsByQuery: Türkçe büyük/küçük harf duyarsız ada göre süzer", () => {
  const threads = [
    { id: "a", title: "İş planı", threadDate: "2026-10-23", createdAt: "", updatedAt: "" },
    { id: "b", title: "Akşam yürüyüşü", threadDate: "2026-10-23", createdAt: "", updatedAt: "" },
    { id: "c", title: null, threadDate: "2026-10-22", createdAt: "", updatedAt: "" },
  ];
  assert.deepEqual(filterThreadsByQuery(threads, "iş").map((thread) => thread.id), ["a"]);
  assert.deepEqual(filterThreadsByQuery(threads, "  YÜRÜ ").map((thread) => thread.id), ["b"]);
  assert.deepEqual(filterThreadsByQuery(threads, "yeni").map((thread) => thread.id), ["c"]);
  assert.equal(filterThreadsByQuery(threads, "").length, 3);
});

test("günlük hak göstergesi: sakin, az kaldı ve bitti", () => {
  const resetsAt = "2026-11-02T21:00:00.000Z";
  assert.equal(usageLevel({ limit: 5, remaining: 3 }), "calm");
  assert.equal(usageLevel({ limit: 5, remaining: 1 }), "low");
  assert.equal(usageLevel({ limit: 20, remaining: 4 }), "low");
  assert.equal(usageLevel({ limit: 20, remaining: 5 }), "calm");
  assert.equal(usageLevel({ limit: 5, remaining: 0 }), "out");
  assert.equal(usageLabel({ limit: 5, used: 2, remaining: 3, resetsAt }), "Bugün 3/5 kaldı");
  assert.equal(usageLabel({ limit: 5, used: 5, remaining: 0, resetsAt }), "Bugünkü AI hakkın doldu · 00:00'da yenilenir");
});

test("hızlı komutlar Lumi'nin yapabildiklerini gösterir; görev yoksa sadeleştirme yerine plan önerir", () => {
  const withTasks = buildQuickPrompts({ openTasks: 3 });
  assert.deepEqual(withTasks, [
    { label: "Günü sadeleştir", text: "Bugünümü sadeleştir." },
    { label: "Görev ekle", text: "Yarın 10'a diş randevusu ekle." },
    { label: "Su yaz", text: "2 bardak su yaz." },
  ]);
  assert.deepEqual(buildQuickPrompts({ openTasks: 0 })[0], { label: "Günü planla", text: "Bugün için kısa bir plan yapalım." });
  // Görevler henüz okunmadıysa da (null) sadeleştirme önerilir.
  assert.equal(buildQuickPrompts({ openTasks: null })[0].label, "Günü sadeleştir");
  // Asistanın eylem yapamadığını söyleyen eski metin kalmadı.
  for (const prompt of withTasks) assert.doesNotMatch(`${prompt.label} ${prompt.text}`, /read-only|salt okunur|yapamam/i);
});

test("upsertThreadInOrder: istek başladıktan sonra yeniden adlandırılan sohbetin adı cevaptaki eski adla ezilmez", () => {
  const renamed = { id: "t", title: "Sabah planı", threadDate: "2026-10-23", createdAt: "2026-10-23T06:05:00Z", updatedAt: "" };
  const fromDoneEvent = { ...renamed, title: "Bugün ne yapayım", updatedAt: "2026-10-23T09:00:00Z" };

  const [kept] = upsertThreadInOrder([renamed], fromDoneEvent, { keepTitle: true });
  assert.equal(kept.title, "Sabah planı");
  assert.equal(kept.updatedAt, "2026-10-23T09:00:00Z");
  assert.equal(upsertThreadInOrder([renamed], fromDoneEvent)[0].title, "Bugün ne yapayım");
});

test("gönder düğmesi: çevrimdışıyken her mesajda kapalı; hak bitince yalnız bellek komutu dışındakiler", () => {
  assert.deepEqual(composerSendBlock({ canWrite: true, limitReached: false, draftAllowed: true }), {
    blocked: false,
    offline: false,
    limit: false,
  });
  assert.deepEqual(composerSendBlock({ canWrite: false, limitReached: false, draftAllowed: true }), {
    blocked: true,
    offline: true,
    limit: false,
  });
  // Hak bitti ama bellek komutu ("Bunu hatırla") gönderilebilir; çevrimdışıyken o da kapalı.
  assert.deepEqual(composerSendBlock({ canWrite: true, limitReached: true, draftAllowed: true }).blocked, false);
  assert.deepEqual(composerSendBlock({ canWrite: true, limitReached: true, draftAllowed: false }), {
    blocked: true,
    offline: false,
    limit: true,
  });
  assert.deepEqual(composerSendBlock({ canWrite: false, limitReached: true, draftAllowed: false }), {
    blocked: true,
    offline: true,
    limit: true,
  });
});
