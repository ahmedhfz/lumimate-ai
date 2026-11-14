import assert from "node:assert/strict";
import test from "node:test";
import { registerRouteHooks } from "./helpers/route-hooks.mjs";

// Ayarlar → Ana ekran kısayolları: kişisel API anahtarlarının saf görünüm kuralları.
registerRouteHooks();

const {
  activeKeys,
  createKeyErrorMessage,
  keyDetail,
  keyNameError,
  lastUseText,
  mapPersonalApiKeys,
  normalizeKeyName,
  personalApiSummary,
  relativeTime,
  revokeKeyErrorMessage,
  shortDate,
  shortcutExamples,
} = await import("../../components/settings/personal-api-model.ts");

const NOW = new Date("2026-11-13T12:00:00Z");

const row = (overrides = {}) => ({
  id: "k1",
  name: "Telefon",
  key_prefix: "lm_Ab12Cd34",
  created_at: "2026-11-10T09:00:00Z",
  last_used_at: null,
  revoked_at: null,
  ...overrides,
});

test("RPC satırları modele çevrilir; bozuk satır atlanır", () => {
  assert.deepEqual(mapPersonalApiKeys([row({ last_used_at: "2026-11-13T11:55:00Z" }), { id: 5 }, null]), [
    {
      id: "k1",
      name: "Telefon",
      prefix: "lm_Ab12Cd34",
      createdAt: "2026-11-10T09:00:00Z",
      lastUsedAt: "2026-11-13T11:55:00Z",
      revokedAt: null,
    },
  ]);
  assert.deepEqual(mapPersonalApiKeys(null), []);
});

test("zaman metinleri kısa ve Türkçedir", () => {
  assert.equal(relativeTime("2026-11-13T11:59:40Z", NOW), "az önce");
  assert.equal(relativeTime("2026-11-13T11:55:00Z", NOW), "5 dk önce");
  assert.equal(relativeTime("2026-11-13T09:00:00Z", NOW), "3 sa önce");
  assert.equal(relativeTime("2026-11-12T08:00:00Z", NOW), "dün");
  assert.equal(relativeTime("2026-11-02T08:00:00Z", NOW), shortDate("2026-11-02T08:00:00Z", NOW));
  assert.match(shortDate("2026-11-02T08:00:00Z", NOW), /^2 Kas/);
  assert.match(shortDate("2025-11-02T08:00:00Z", NOW), /2025/);
  assert.equal(lastUseText({ lastUsedAt: null }, NOW), "Henüz kullanılmadı");
  assert.equal(lastUseText({ lastUsedAt: "2026-11-13T11:55:00Z" }, NOW), "Son kullanım 5 dk önce");
});

test("liste satırı etkin anahtarda oluşturulma ve son kullanımı, iptal edilende iptal gününü yazar", () => {
  const [active, revoked] = mapPersonalApiKeys([row(), row({ id: "k2", revoked_at: "2026-11-12T10:00:00Z" })]);
  assert.equal(keyDetail(active, NOW), `${shortDate(active.createdAt, NOW)} oluşturuldu · Henüz kullanılmadı`);
  assert.equal(keyDetail(revoked, NOW), `İptal edildi · ${shortDate("2026-11-12T10:00:00Z", NOW)}`);
  assert.deepEqual(activeKeys([active, revoked]).map((key) => key.id), ["k1"]);
});

test("Ayarlar satırının özeti etkin anahtar sayısını ve en son kullanımı söyler", () => {
  assert.equal(personalApiSummary([], NOW), "Tek dokunuşla su ve görev eklemek için anahtar oluştur");
  assert.equal(
    personalApiSummary(mapPersonalApiKeys([row({ revoked_at: "2026-11-12T10:00:00Z" })]), NOW),
    "Tek dokunuşla su ve görev eklemek için anahtar oluştur",
  );
  assert.equal(personalApiSummary(mapPersonalApiKeys([row()]), NOW), "1 etkin anahtar · henüz kullanılmadı");
  assert.equal(
    personalApiSummary(
      mapPersonalApiKeys([
        row({ last_used_at: "2026-11-13T09:00:00Z" }),
        row({ id: "k2", last_used_at: "2026-11-13T11:55:00Z" }),
        row({ id: "k3", revoked_at: "2026-11-13T11:59:00Z", last_used_at: "2026-11-13T11:59:00Z" }),
      ]),
      NOW,
    ),
    "2 etkin anahtar · son kullanım 5 dk önce",
  );
});

test("anahtar adı kırpılır; boş ve 40 karakterden uzun ad reddedilir", () => {
  assert.equal(normalizeKeyName("  Telefon \t kısayolu "), "Telefon kısayolu");
  assert.equal(keyNameError("Telefon"), null);
  assert.equal(keyNameError("a".repeat(40)), null);
  assert.match(keyNameError("   "), /ad ver/);
  assert.match(keyNameError("a".repeat(41)), /en çok 40/);
});

test("RPC hataları ham mesaj olmadan Türkçe metne çevrilir", () => {
  assert.match(createKeyErrorMessage({ code: "54000", details: "active_limit" }), /En çok 5 etkin anahtar/);
  assert.match(createKeyErrorMessage({ code: "54000", details: "daily_limit" }), /Bugün çok fazla/);
  assert.match(createKeyErrorMessage({ code: "22023" }), /1-40/);
  assert.equal(createKeyErrorMessage({ code: "XX000", message: "secret detail" }), "Anahtar oluşturulamadı. Tekrar dene.");
  assert.match(revokeKeyErrorMessage({ code: "P0002" }), /bulunamadı/);
  assert.equal(revokeKeyErrorMessage(null), "Anahtar iptal edilemedi. Tekrar dene.");
});

test("kurulum örnekleri sayfanın kökeniyle doğru uçları ve geçerli JSON gövdeleri verir", () => {
  const [water, task] = shortcutExamples("https://lumimate.example");
  assert.equal(water.url, "https://lumimate.example/api/v1/water");
  assert.deepEqual(JSON.parse(water.body), { ml: 250 });
  assert.equal(task.url, "https://lumimate.example/api/v1/tasks");
  assert.deepEqual(JSON.parse(task.body), { text: "yarın 15:00 dişçi" });
});
