import assert from "node:assert/strict";
import test from "node:test";
import { registerRouteHooks } from "./helpers/route-hooks.mjs";

// Ayarlar → Takvim adresi: saf görünüm kuralları (RPC satırı, satır özeti, ayrıntı, hata metinleri, tam adres).
registerRouteHooks();

const {
  calendarFeedDetail,
  calendarFeedSummary,
  createFeedErrorMessage,
  createdFeed,
  deleteFeedErrorMessage,
  lastFetchText,
  mapCalendarFeed,
} = await import("../../components/settings/calendar-feed-model.ts");

const NOW = new Date("2026-11-16T12:00:00.000Z");
const TOKEN = `lmc_${"Ab3_-x".repeat(7)}Q`;

test("RPC satırı modele çevrilir; boş ya da bozuk cevap adres yok demektir", () => {
  assert.deepEqual(
    mapCalendarFeed([{ token_prefix: "lmc_Ab3_-xAb", created_at: "2026-11-14T08:00:00Z", last_fetched_at: null }]),
    { prefix: "lmc_Ab3_-xAb", createdAt: "2026-11-14T08:00:00Z", lastFetchedAt: null },
  );
  assert.equal(
    mapCalendarFeed([{ token_prefix: "lmc_Ab3_-xAb", created_at: "2026-11-14T08:00:00Z", last_fetched_at: "2026-11-16T10:00:00Z" }])
      .lastFetchedAt,
    "2026-11-16T10:00:00Z",
  );
  for (const rows of [[], null, undefined, "x", [{}], [{ token_prefix: 1, created_at: "x" }]]) {
    assert.equal(mapCalendarFeed(rows), null);
  }
});

test("satır özeti ve paneldeki ayrıntı", () => {
  assert.equal(calendarFeedSummary(null, NOW), "Görevlerini Google Takvim'de ve telefonunun takviminde gör");
  const unread = { prefix: "lmc_Ab3_-xAb", createdAt: "2026-11-14T08:00:00Z", lastFetchedAt: null };
  assert.equal(calendarFeedSummary(unread, NOW), "Açık · henüz okunmadı");
  assert.equal(calendarFeedDetail(unread, NOW), "14 Kas oluşturuldu · Henüz okunmadı");
  const read = { ...unread, lastFetchedAt: "2026-11-16T10:00:00Z" };
  assert.equal(calendarFeedSummary(read, NOW), "Açık · son okunma 2 sa önce");
  assert.equal(lastFetchText(read, NOW), "Son okunma 2 sa önce");
});

test("tam adres sayfanın kökeninden kurulur", () => {
  assert.deepEqual(createdFeed("https://app.example.test", TOKEN, false), {
    url: `https://app.example.test/api/v1/calendar/${TOKEN}.ics`,
    replaced: false,
  });
});

test("hata metinleri ham veritabanı mesajı göstermez", () => {
  assert.equal(createFeedErrorMessage({ code: "42501" }, false), "Oturumun yenilenmeli; sayfayı yenileyip tekrar dene.");
  assert.equal(createFeedErrorMessage({ code: "XX000" }, false), "Adres oluşturulamadı. Tekrar dene.");
  assert.equal(createFeedErrorMessage(null, true), "Yeni adres alınamadı. Tekrar dene.");
  assert.equal(deleteFeedErrorMessage({ code: "XX000" }), "Adres kapatılamadı. Tekrar dene.");
});
