import assert from "node:assert/strict";
import test from "node:test";

import {
  buildInsightRows,
  buildRankView,
  buildStreakDots,
  longDayLabel,
  nextRankLabel,
  numberDativeSuffix,
  rankDative,
  shiftDateKey,
  streakCopy,
  summarizeLastSevenDays,
} from "../../components/progress/progress-model.ts";

// 2026-10-21 Çarşamba.
const TODAY = "2026-10-21";

function streakDays(states) {
  // states: son 10 gün, sonda bugün ("d" tamamlandı, "m" tamamlanmadı).
  return states.split("").map((code, index) => ({
    date: shiftDateKey(TODAY, index - (states.length - 1)),
    label: "",
    state: code === "d" ? "done" : "missed",
    today: index === states.length - 1,
  }));
}

function profile(overrides = {}) {
  return {
    displayName: "Test",
    email: "test@example.com",
    avatarUrl: null,
    initials: "T",
    totalXp: 1240,
    currentRank: 6,
    rankName: "Rank 6",
    currentRankMinXp: 1000,
    nextRankMinXp: 1400,
    nextRankName: "Rank 7",
    ...overrides,
  };
}

function stat(date, completedCount, totalCount, xp) {
  return { date, completedCount, totalCount, xp };
}

test("numberDativeSuffix sayının okunuşuna göre yönelme ekini verir", () => {
  const cases = {
    0: "a", 1: "e", 2: "ye", 3: "e", 4: "e", 5: "e", 6: "ya", 7: "ye", 8: "e", 9: "a",
    10: "a", 20: "ye", 30: "a", 40: "a", 50: "ye", 60: "a", 70: "e", 80: "e", 90: "a",
    100: "e", 200: "e", 1000: "e", 16: "ya", 19: "a",
  };
  for (const [value, suffix] of Object.entries(cases)) {
    assert.equal(numberDativeSuffix(Number(value)), suffix, `${value}`);
  }
});

test("rankDative sayıyla biten adlara kesme ve ek koyar", () => {
  assert.equal(rankDative("Rank 7"), "Rank 7'ye");
  assert.equal(rankDative("Rank 10"), "Rank 10'a");
  assert.equal(rankDative("Rank 20"), "Rank 20'ye");
  assert.equal(rankDative("Usta"), "Usta seviyesine");
});

test("nextRankLabel kalan XP'yi biçimler, sonraki rank yoksa en yüksek rank der", () => {
  assert.equal(nextRankLabel("Rank 7", 160), "Rank 7'ye 160 XP");
  assert.equal(nextRankLabel("Rank 10", 1200), "Rank 10'a 1.200 XP");
  assert.equal(nextRankLabel("Rank 3", -5), "Rank 3'e 0 XP");
  assert.equal(nextRankLabel(null, null), "En yüksek rank");
  assert.equal(nextRankLabel("Rank 7", null), "En yüksek rank");
});

test("shiftDateKey ay ve yıl sınırında doğru gün verir", () => {
  assert.equal(shiftDateKey("2026-10-21", -6), "2026-10-15");
  assert.equal(shiftDateKey("2026-03-01", -1), "2026-02-28");
  assert.equal(shiftDateKey("2026-12-31", 1), "2027-01-01");
  assert.equal(longDayLabel("2026-10-21"), "21 Ekim Çarşamba");
});

test("buildRankView sonraki rank'e kalan XP'yi ve aralık yüzdesini hesaplar", () => {
  const view = buildRankView(profile());
  assert.equal(view.remainingXp, 160);
  assert.equal(view.percent, 60);
  assert.equal(view.nextRankName, "Rank 7");

  // Ad gelmezse sıradaki numaradan türetilir; yüzde 0–100 aralığında kalır.
  const fallback = buildRankView(profile({ nextRankName: undefined, totalXp: 900 }));
  assert.equal(fallback.nextRankName, "Rank 7");
  assert.equal(fallback.percent, 0);
  assert.equal(fallback.remainingXp, 500);

  const top = buildRankView(profile({ currentRank: 20, rankName: "Rank 20", nextRankMinXp: null, nextRankName: null, totalXp: 16000 }));
  assert.equal(top.nextRankName, null);
  assert.equal(top.remainingXp, null);
  assert.equal(top.percent, 100);
});

test("buildStreakDots bugünü bekleyen, geçmiş günleri kaçırılmış sayar", () => {
  const dots = buildStreakDots(streakDays("ddddddddmm"));
  assert.equal(dots.length, 10);
  assert.deepEqual(dots.map((dot) => dot.tiny), ["Pt", "Sa", "Ça", "Pe", "Cu", "Ct", "Pz", "Pt", "Sa", "Ça"]);
  assert.equal(dots[8].state, "missed");
  assert.equal(dots[9].state, "pending");
  assert.equal(dots[9].isToday, true);
  assert.equal(dots[9].label, "21 Ekim Çarşamba: bugün, henüz tamamlanan görev yok");
  assert.equal(dots[0].label, "12 Ekim Pazartesi: görev tamamlandı");
});

test("streakCopy rekoru ve yarınki hedefi söyler, sıfır seride durumu anlatır", () => {
  const active = streakCopy(12, 21, buildStreakDots(streakDays("dddddddddd")));
  // "yarın N olsun" bölünmez boşluklarla tek parça kalır (dar ekranda satır ortadan kırılmasın).
  assert.deepEqual(active, { title: "12 günlük seri", detail: "Rekorun 21 gün · yarın 13 olsun", active: true });

  assert.equal(streakCopy(5, 5, []).detail, "Bu senin rekorun · yarın 6 olsun");
  assert.equal(streakCopy(1, 1, []).detail, "Seri başladı · yarın 2 olsun");

  const waiting = streakCopy(0, 21, buildStreakDots(streakDays("mmmmmmmmdm")));
  assert.equal(waiting.title, "Seri seni bekliyor");
  assert.equal(waiting.detail, "Rekorun 21 gün · bugün bir görev bitir, seri sürsün");
  assert.equal(waiting.active, false);

  assert.equal(streakCopy(0, 21, buildStreakDots(streakDays("mmmmmmmmmm"))).title, "Yeni seri zamanı");
  assert.deepEqual(streakCopy(0, 0, buildStreakDots(streakDays("mmmmmmmmmm"))), {
    title: "Henüz seri yok",
    detail: "Bugün bir görev bitir, ilk serin başlasın",
    active: false,
  });
});

test("summarizeLastSevenDays bugün dahil son 7 günü özetler", () => {
  // RPC penceresi: önceki ve bu ISO haftası (12–25 Ekim).
  const stats = Array.from({ length: 14 }, (_, index) => stat(shiftDateKey("2026-10-12", index), 0, 0, 0));
  const set = (date, completed, total, xp) => {
    stats[stats.findIndex((row) => row.date === date)] = stat(date, completed, total, xp);
  };
  set("2026-10-14", 9, 9, 90); // pencere dışı (8 gün önce)
  set("2026-10-15", 2, 3, 20);
  set("2026-10-18", 3, 3, 40);
  set("2026-10-20", 3, 4, 30);
  set("2026-10-21", 1, 4, 10);
  set("2026-10-23", 5, 5, 50); // gelecek gün, pencere dışı

  const week = summarizeLastSevenDays(stats, TODAY);
  assert.deepEqual(week.days.map((day) => day.date), [
    "2026-10-15", "2026-10-16", "2026-10-17", "2026-10-18", "2026-10-19", "2026-10-20", "2026-10-21",
  ]);
  assert.deepEqual(week.days.map((day) => day.short), ["Per", "Cum", "Cmt", "Paz", "Pzt", "Sal", "Çar"]);
  assert.equal(week.days[6].isToday, true);
  assert.equal(week.completed, 9);
  assert.equal(week.total, 14);
  assert.equal(week.xp, 100);
  assert.equal(week.completionRate, 64);
  // Eşitlikte en eski gün (Pazar 3, Salı 3).
  assert.equal(week.best?.date, "2026-10-18");
  // Ölçek haftanın en yüksek günü: en yoğun gün izi doldurur.
  assert.equal(week.scaleMax, 3);

  const empty = summarizeLastSevenDays([], TODAY);
  assert.equal(empty.completed, 0);
  assert.equal(empty.completionRate, null);
  assert.equal(empty.best, null);
  assert.equal(empty.scaleMax, 3);
});

test("summarizeLastSevenDays ölçeği en yüksek güne göre büyütür, en az 3", () => {
  const week = summarizeLastSevenDays([stat(TODAY, 11, 12, 120)], TODAY);
  assert.equal(week.scaleMax, 11);

  // Tek görevlik gün dolu çubuk gibi görünmez.
  const light = summarizeLastSevenDays([stat(TODAY, 1, 2, 10)], TODAY);
  assert.equal(light.scaleMax, 3);
});

test("buildInsightRows veriyle içgörü, ardından önerileri sıralar", () => {
  const stats = [stat("2026-10-18", 3, 3, 40), stat("2026-10-20", 3, 4, 30), stat(TODAY, 1, 4, 20)];
  const week = summarizeLastSevenDays(stats, TODAY);
  const rank = buildRankView(profile());
  const suggestion = { id: "simplify-today", title: "Bugünü sadeleştir", description: "Açık görev çok.", checks: [], accent: "purple" };
  const rows = buildInsightRows(week, rank, [suggestion]);
  const text = (row) => row.parts.map((part) => part.text).join("");

  assert.deepEqual(rows.map((row) => row.key), ["best-day", "rhythm", "xp-pace", "suggestion-simplify-today"]);
  assert.equal(text(rows[0]), "En verimli günün Pazar: 3 görev tamamladın. Zor işleri pazarlara koymayı dene.");
  assert.equal(text(rows[1]), "Son 7 günde tamamlama oranın %64. Güne daha az ama net görev koymak oranı yükseltir.");
  // 90 XP / 7 gün ≈ 12,9 XP/gün → 160 XP için 12,4 → 13 gün.
  assert.equal(text(rows[2]), "Son 7 günde 90 XP kazandın. Bu tempoyla Rank 7'ye yaklaşık 13 günde ulaşırsın.");
  assert.equal(text(rows[3]), "Bugünü sadeleştir. Açık görev çok.");
});

test("buildInsightRows tek aktif günde 'en verimli gün' demez, uzak tahmin yapmaz", () => {
  const week = summarizeLastSevenDays([stat(TODAY, 1, 2, 10)], TODAY);
  const rows = buildInsightRows(week, buildRankView(profile({ totalXp: 1000 })), []);
  assert.deepEqual(rows.map((row) => row.key), ["rhythm", "xp-pace"]);
  // 400 XP / (10/7) = 280 gün > 60 gün: tahmin yok.
  assert.equal(rows[1].parts.map((part) => part.text).join(""), "Son 7 günde 10 XP kazandın.");
});

test("buildInsightRows boş haftada kartların söylediğini tekrar etmez", () => {
  // Son 7 gün kartı sıfırları zaten gösterir; satır yoksa İçgörüler kendi boş durum metnini gösterir.
  assert.deepEqual(buildInsightRows(summarizeLastSevenDays([], TODAY), buildRankView(profile()), []), []);
  assert.deepEqual(buildInsightRows(null, null, []), []);
});

test("buildInsightRows seri kartı görünürken 'Seriyi başlat' önerisini süzer", () => {
  const start = { id: "start-streak", title: "Seriyi başlat", description: "Bugün henüz tamamlanan görev yok.", checks: [], accent: "green" };
  const energy = { id: "energy-break", title: "Enerji molası ekle", description: "Mola yok.", checks: [], accent: "orange" };
  const week = summarizeLastSevenDays([], TODAY);

  assert.deepEqual(
    buildInsightRows(week, null, [start, energy], { streakShown: true }).map((row) => row.key),
    ["suggestion-energy-break"],
  );
  // Seri kartı yoksa (analitik yüklenemedi) öneri tek kaynak olduğu için kalır.
  assert.deepEqual(
    buildInsightRows(null, null, [start, energy]).map((row) => row.key),
    ["suggestion-start-streak", "suggestion-energy-break"],
  );
});

test("buildInsightRows rank bilinmiyorsa XP temposundan rank tahmini yapmaz", () => {
  const week = summarizeLastSevenDays([stat("2026-10-20", 3, 4, 90), stat(TODAY, 2, 3, 80)], TODAY);
  const pace = buildInsightRows(week, null, []).find((row) => row.key === "xp-pace");
  assert.equal(pace.parts.map((part) => part.text).join(""), "Son 7 günde 170 XP kazandın.");
});
