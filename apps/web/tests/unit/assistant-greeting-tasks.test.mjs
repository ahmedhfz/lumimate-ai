import assert from "node:assert/strict";
import test from "node:test";
import { registerRouteHooks } from "./helpers/route-hooks.mjs";

// Asistan karşılamasının görev özeti Bugün ekranıyla aynı tanımdadır: "sırada" Bugün'deki "Sıradaki" kartının görevi
// (pickFocusTask: şu an süren, yoksa saati gelmemiş en yakın açık görev); saati geçmiş açık görev (isTaskMissed) sırada
// söylenmez, "Kaçırılanlar" gibi sayılır. today-model "@/..." içe aktardığı için kancalar yüklenir.
registerRouteHooks();

const { greetingTasksFor } = await import("../../components/assistant/greeting-tasks.ts");
const { buildGreeting } = await import("../../components/assistant/chat-format.ts");

const at = (clock) => {
  const [hours, minutes] = clock.split(":").map(Number);
  return hours * 60 + minutes;
};

let seq = 0;
function task(title, start, end, overrides = {}) {
  seq += 1;
  return {
    id: `g${seq}`,
    title,
    description: "",
    category: "Sağlık",
    color: "green",
    scope: "task",
    priority: "medium",
    dueDate: "2026-11-26",
    startTime: start,
    endTime: end ?? start,
    hasEndTime: end !== null,
    status: "todo",
    createdAt: "2026-11-20T08:00:00Z",
    xpReward: 20,
    ...overrides,
  };
}

const greet = (tone, tasks) => buildGreeting({ kind: "greet", tone, name: "Emre", hello: "Günaydın", tasks });

test("canlıdaki durum: 07:30–08:00 görevi 10:21'de kaçırılmış, sırada söylenmez; sıradaki saati gelmemiş görevdir", () => {
  const walk = task("Sabah yürüyüşü", "07:30", "08:00");
  const vitamin = task("Vitamin al", "09:00", null, { status: "done" });
  const water = task("Su iç ve esne", "11:00", null);
  const summary = greetingTasksFor([walk, vitamin, water], at("10:21"));
  assert.deepEqual(summary, { total: 3, done: 1, missed: 1, next: { title: "Su iç ve esne", time: "11:00", live: false } });
  assert.equal(
    greet("friend", summary),
    "Günaydın Emre! Bugün 3 görevin var, 1 tanesini çoktan bitirdin. Sırada Su iç ve esne var, saat 11:00.",
  );
});

test("şu an süren görev sıradakidir ve 'şimdi' diye söylenir", () => {
  const walk = task("Sabah yürüyüşü", "07:30", "08:00");
  const summary = greetingTasksFor([walk, task("Rapor", "10:00", "11:00")], at("07:45"));
  assert.deepEqual(summary.next, { title: "Sabah yürüyüşü", time: "07:30", live: true });
  assert.equal(greet("friend", summary), "Günaydın Emre! Bugün 2 görevin var. Şu an Sabah yürüyüşü zamanı.");
  assert.equal(greet("calm_supporter", summary), "Günaydın Emre! Bugün 2 görevin var. Şimdi: Sabah yürüyüşü.");
  assert.equal(greet("direct_assistant", summary), "Emre, bugün 2 görev var. Şimdi: Sabah yürüyüşü.");
});

test("sıradaki yok, kaçırılan var: 'sırada' denmez, Kaçırılanlar sakin bir dille anılır (dört ton)", () => {
  const tasks = [
    task("Sabah yürüyüşü", "07:30", "08:00"),
    task("Market alışverişi", "09:00", null),
    task("Vitamin al", "09:00", null, { status: "done" }),
  ];
  const summary = greetingTasksFor(tasks, at("21:00"));
  assert.deepEqual(summary, { total: 3, done: 1, missed: 2, next: null });
  const texts = {
    friend: greet("friend", summary),
    life_coach: greet("life_coach", summary),
    calm_supporter: greet("calm_supporter", summary),
    direct_assistant: greet("direct_assistant", summary),
  };
  assert.equal(
    texts.friend,
    "Günaydın Emre! Bugün 3 görevin var, 1 tanesini çoktan bitirdin. Saati geçen 2 görev Kaçırılanlar'da; istersen birlikte yeniden planlayalım.",
  );
  assert.equal(
    texts.life_coach,
    "Günaydın Emre. Bugün 3 görevin var, 1 tanesi tamam. Saati geçen 2 görev Kaçırılanlar'da; hangisini yeniden planlayalım?",
  );
  assert.equal(
    texts.calm_supporter,
    "Günaydın Emre! Bugün 3 görevin var, 1 tanesini bitirdin. Saati geçen 2 görev Kaçırılanlar'da; acele yok, birlikte bakabiliriz.",
  );
  assert.equal(texts.direct_assistant, "Emre, bugün 3 görev var, 1 tanesi bitti. Sırada görev yok; Kaçırılanlar: 2.");
  for (const text of Object.values(texts)) assert.doesNotMatch(text, /Sırada (?!görev yok)|Sıradaki|ana hedefi/);
});

test("saat bilinmiyorsa (hidrasyon karesi) sıradaki ve kaçırılan söylenmez", () => {
  const summary = greetingTasksFor([task("Sabah yürüyüşü", "07:30", "08:00")], null);
  assert.deepEqual(summary, { total: 1, done: 0, missed: 0, next: null });
});

test("hepsi bitmiş ve boş gün değişmez", () => {
  assert.deepEqual(greetingTasksFor([], at("10:00")), { total: 0, done: 0, missed: 0, next: null });
  const done = greetingTasksFor([task("Koşu", "07:00", "07:30", { status: "done" })], at("10:00"));
  assert.deepEqual(done, { total: 1, done: 1, missed: 0, next: null });
  assert.equal(greet("friend", done), "Günaydın Emre! Bugünkü görevini bitirdin. Harika gidiyorsun.");
});
