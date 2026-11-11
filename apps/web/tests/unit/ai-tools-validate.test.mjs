import assert from "node:assert/strict";
import test from "node:test";
import { registerRouteHooks } from "./helpers/route-hooks.mjs";

// Asistan araçlarının elle yazılmış doğrulayıcıları: normalleştirme, kısa Türkçe hata, strict uyumlu şema üretimi.
// validate.ts @lumimate/shared'i (uzantısız iç içe aktarmalar) kullandığı için kancalar yüklenir.
registerRouteHooks();

const { arrayOf, boolean, dateKey, enumOf, integer, nullable, number, object, optional, ref, string, timeOfDay, uuid } =
  await import("../../lib/ai/tools/validate.ts");

const errorOf = (result) => {
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "invalid_input");
  return result.error.message;
};

test("string kırpar, boşlukları teke indirir, sınırları uygular", () => {
  const title = string({ max: 11 });
  assert.deepEqual(title.parse("  Rapor \n bitir  ", "title"), { ok: true, value: "Rapor bitir" });
  assert.match(errorOf(title.parse("   ", "title")), /^title: boş olamaz/);
  assert.match(errorOf(title.parse("x".repeat(12), "title")), /en fazla 11 karakter/);
  assert.match(errorOf(title.parse(42, "title")), /metin olmalı/);
  assert.match(errorOf(title.parse("a\u0000b", "title")), /geçersiz karakter/);
  assert.match(errorOf(title.parse(undefined, "title")), /zorunlu alan eksik/);

  const note = string({ max: 50, multiline: true });
  assert.deepEqual(note.parse("  bir\r\niki  "), { ok: true, value: "bir\niki" });
  assert.deepEqual(string({ max: 5, min: 0 }).parse("  "), { ok: true, value: "" });
});

test("string şeması strict'te desteklenmeyen minLength/maxLength taşımaz, sınır açıklamada", () => {
  const schema = string({ max: 120, description: "Görev başlığı" }).schema;
  assert.deepEqual(schema, { type: "string", description: "Görev başlığı (en fazla 120 karakter)" });
});

test("enumOf büyük/küçük harf duyarsız, Türkçe harflerle de eşleşir ve kanonik değeri döner", () => {
  const priority = enumOf(["low", "medium", "high"]);
  assert.deepEqual(priority.parse("HIGH"), { ok: true, value: "high" });
  assert.match(errorOf(priority.parse("çok")), /şunlardan biri olmalı: low, medium, high/);

  const category = enumOf(["İş", "Kişisel"]);
  assert.deepEqual(category.parse("iş"), { ok: true, value: "İş" });
  assert.deepEqual(category.parse("KİŞİSEL"), { ok: true, value: "Kişisel" });
  assert.equal(enumOf(["a"], { caseSensitive: true }).parse("A").ok, false);
  assert.deepEqual(priority.schema, { type: "string", enum: ["low", "medium", "high"] });
});

test("integer ve number: metin sayıyı kabul eder, aralığı uygular, şemada min/max yoktur", () => {
  const count = integer({ min: 1, max: 10 });
  assert.deepEqual(count.parse("3"), { ok: true, value: 3 });
  assert.match(errorOf(count.parse(3.5)), /tam sayı/);
  assert.match(errorOf(count.parse(11)), /1 ile 10 arasında/);
  assert.equal("minimum" in count.schema || "maximum" in count.schema, false);

  const weight = number({ min: 20, max: 400, decimals: 1 });
  assert.deepEqual(weight.parse("72,46"), { ok: true, value: 72.5 });
  assert.match(errorOf(weight.parse(Number.NaN)), /sayı olmalı/);
  assert.match(errorOf(weight.parse(500)), /20 ile 400/);
});

test("boolean yalnız true/false kabul eder", () => {
  assert.deepEqual(boolean().parse("true"), { ok: true, value: true });
  assert.deepEqual(boolean().parse(false), { ok: true, value: false });
  assert.match(errorOf(boolean().parse(1)), /true ya da false/);
});

test("dateKey gerçek takvim günü ister, timeOfDay HH:MM'e normalleştirir", () => {
  assert.deepEqual(dateKey().parse("2026-11-12"), { ok: true, value: "2026-11-12" });
  assert.match(errorOf(dateKey().parse("2026-02-30", "due")), /^due: YYYY-MM-DD/);
  assert.equal(dateKey().schema.format, "date");

  assert.deepEqual(timeOfDay().parse("9:05"), { ok: true, value: "09:05" });
  assert.deepEqual(timeOfDay().parse("09:05:30"), { ok: true, value: "09:05" });
  assert.match(errorOf(timeOfDay().parse("24:00")), /SS:DD/);
  assert.match(errorOf(timeOfDay().parse("9.30")), /SS:DD/);
});

test("ref yalnız kendi türünün takma kimliğini kabul eder; UUID ve başka tür reddedilir", () => {
  const task = ref("task");
  assert.deepEqual(task.parse(" T3 "), { ok: true, value: "t3" });
  assert.match(errorOf(task.parse("m1")), /t1 gibi bir görev takma kimliği/);
  assert.equal(task.parse("0d3c6c1e-5b8a-4b8e-9c8e-2f3b1a2c4d5e").ok, false);
  assert.equal(task.parse("t0").ok, false);
  assert.equal(task.schema.pattern, "^t[1-9][0-9]*$");
});

test("object bilinmeyen alanı reddeder, eksik zorunlu alanı yoluyla bildirir, opsiyoneli atlar", () => {
  const input = object({
    title: string({ max: 20 }),
    due: optional(dateKey()),
    start: optional(nullable(timeOfDay())),
    items: optional(arrayOf(object({ name: string({ max: 10 }) }), { max: 2, min: 1 })),
  });

  assert.deepEqual(input.parse({ title: "Rapor", due: null }), { ok: true, value: { title: "Rapor" } });
  assert.deepEqual(input.parse({ title: "Rapor", start: null }), { ok: true, value: { title: "Rapor", start: null } });
  assert.match(errorOf(input.parse({ title: "Rapor", extra: 1 })), /bilinmeyen alan: extra/);
  assert.match(errorOf(input.parse({})), /^title: zorunlu alan eksik/);
  assert.match(errorOf(input.parse([])), /nesne olmalı/);
  assert.match(errorOf(input.parse({ title: "x", items: [{ name: "a" }, { name: "" }] })), /^items\[1\]\.name: boş olamaz/);
  assert.match(errorOf(input.parse({ title: "x", items: [] })), /en az 1 öğe/);
  assert.match(errorOf(input.parse({ title: "x", items: [{ name: "a" }, { name: "b" }, { name: "c" }] })), /en fazla 2 öğe/);

  assert.deepEqual(input.schema.required, ["title"]);
  assert.equal(input.schema.additionalProperties, false);
  assert.deepEqual(input.schema.properties.start.anyOf[1], { type: "null" });
  assert.equal(input.schema.properties.items.minItems, 1);
  assert.equal(input.schema.properties.items.items.additionalProperties, false);
});

test("uuid saklanan args için gerçek kimliği doğrular", () => {
  assert.deepEqual(uuid().parse("0D3C6C1E-5B8A-4B8E-9C8E-2F3B1A2C4D5E"), {
    ok: true,
    value: "0d3c6c1e-5b8a-4b8e-9c8e-2f3b1a2c4d5e",
  });
  assert.equal(uuid().parse("t1").ok, false);
});
