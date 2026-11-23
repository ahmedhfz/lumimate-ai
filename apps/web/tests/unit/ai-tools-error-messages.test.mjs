import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { registerRouteHooks } from "./helpers/route-hooks.mjs";

// Eylem kartının hata metinleri: araçların ürettiği her hata kodunun kartta kısa, Türkçe bir metni olmalı (bilinmeyen
// kod "İşlem tamamlanamadı." gösterir; kullanıcı ne yapacağını bilemez). Kodlar elle listelenmez, araç dosyalarının
// kaynağından toplanır: `fail("kod", …)`, `{ code: "kod", … }`, `TOOL_ERROR.x` ve `fail(koşul ? "a" : "b", …)`.
// Yeni bir hata kodu yazan araç, metnini `action-view.ts` ERROR_MESSAGES'a eklemeden bu testi geçemez.
registerRouteHooks();

const { actionErrorMessage, hasActionErrorMessage } = await import("../../lib/ai/tools/action-view.ts");
const { TOOL_ERROR } = await import("../../lib/ai/tools/constants.ts");

const SOURCES = [
  "task-tools.ts",
  "nutrition-tools.ts",
  "calendar.ts",
  "google-accounts.ts",
  "google-tasks.ts",
  "weather.ts",
  "refs.ts",
  "validate.ts",
];
const CODE = "([a-z][a-z0-9_]*)";
const PATTERNS = [
  new RegExp(`\\bfail\\(\\s*"${CODE}"`, "g"),
  new RegExp(`\\bcode:\\s*"${CODE}"`, "g"),
  new RegExp(`\\bfail\\(\\s*[^,()]*?\\?\\s*"${CODE}"\\s*:\\s*"${CODE}"`, "g"),
];

function readSource(name) {
  return readFileSync(new URL(`../../lib/ai/tools/${name}`, import.meta.url), "utf8");
}

/** Kaynakta üretilen hata kodları (dosya adıyla, hata mesajında hangi dosyadan geldiği görünsün). */
function producedCodes() {
  const codes = new Map();
  const add = (code, file) => codes.set(code, [...(codes.get(code) ?? []), file]);

  for (const file of SOURCES) {
    const source = readSource(file);
    for (const pattern of PATTERNS) {
      for (const match of source.matchAll(pattern)) {
        for (const code of match.slice(1)) if (code) add(code, file);
      }
    }
    for (const match of source.matchAll(/\bTOOL_ERROR\.(\w+)/g)) {
      assert.ok(Object.hasOwn(TOOL_ERROR, match[1]), `${file}: bilinmeyen TOOL_ERROR.${match[1]}`);
      add(TOOL_ERROR[match[1]], file);
    }
    // Kod sabitten gelirse (fail(NO_CHANGE, …)) bu test onu göremez: kodu literal yaz ya da testi genişlet.
    assert.doesNotMatch(source, /\bfail\(\s*[A-Z][A-Z0-9_]*\s*,/, `${file}: fail() kodu literal olmalı`);
  }
  return codes;
}

test("araç dosyalarının ürettiği her hata kodunun kartta metni var", () => {
  const codes = producedCodes();

  // Toplayıcı gerçekten kod buluyor (desen bozulursa test sessizce geçmesin).
  for (const known of [
    "calendar_reauth",
    "calendar_not_connected",
    "calendar_forbidden",
    "calendar_conflict",
    "calendar_read_only",
    "google_account_not_found",
    "google_tasks_no_permission",
    "google_tasks_unavailable",
    "stale_record",
    "date_out_of_range",
    "meal_estimate_refused",
    "meal_estimate_failed",
    "nutrition_db_failed",
    "invalid_undo",
    "unknown_ref",
    "invalid_input",
    "tool_failed",
    "weather_location_missing",
    "weather_out_of_range",
    "weather_rate_limited",
  ]) {
    assert.ok(codes.has(known), `toplayıcı ${known} kodunu bulamadı`);
  }

  const missing = [...codes].filter(([code]) => !hasActionErrorMessage(code)).map(([code, files]) => `${code} (${[...new Set(files)].join(", ")})`);
  assert.deepEqual(missing, [], `metni olmayan hata kodları: ${missing.join("; ")}`);

  // "Zaten böyle" artık hata değil (noop): araçlar no_change hatası üretmez.
  assert.equal(codes.has("no_change"), false);
});

test("yürütücünün bütün hata kodlarının (TOOL_ERROR) kartta metni var", () => {
  for (const code of Object.values(TOOL_ERROR)) {
    assert.ok(hasActionErrorMessage(code), `${code} için metin yok`);
  }
});

test("metinler kısa, Türkçe cümle; bilinmeyen kod genel metne düşer, ham kod gösterilmez", () => {
  for (const code of [...producedCodes().keys(), ...Object.values(TOOL_ERROR)]) {
    const message = actionErrorMessage(code);
    assert.ok(message.length <= 100, `${code}: metin uzun (${message.length})`);
    assert.match(message, /[.!]$/, `${code}: cümle noktayla biter`);
    assert.doesNotMatch(message, /[a-z]+_[a-z_]+/, `${code}: metinde kod geçmez`);
  }
  // Takvim metinleri ne yapılacağını söyler.
  assert.match(actionErrorMessage("calendar_reauth"), /Ayarlar › AI › Bağlantılar/);
  assert.match(actionErrorMessage("calendar_forbidden"), /Google Takvim'den düzenle/);
  assert.match(actionErrorMessage("stale_record"), /bu arada değiş/);

  assert.equal(actionErrorMessage("pg_42P01"), "İşlem tamamlanamadı.");
  assert.equal(actionErrorMessage("constructor"), "İşlem tamamlanamadı.", "nesne prototipindeki adlar metin sayılmaz");
  assert.equal(actionErrorMessage(undefined), "İşlem tamamlanamadı.");
});
