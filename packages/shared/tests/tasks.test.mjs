import assert from "node:assert/strict";
import test from "node:test";
import {
  addDaysToDateKey,
  getIstanbulDateKey,
  isTaskDateKey,
  normalizeTaskCategory,
} from "../src/tasks.ts";

test("İstanbul günü UTC 21:00 sınırında değişir", () => {
  assert.equal(getIstanbulDateKey(new Date("2026-07-14T20:59:59.999Z")), "2026-07-14");
  assert.equal(getIstanbulDateKey(new Date("2026-07-14T21:00:00.000Z")), "2026-07-15");
});

test("takvim aritmetiği saat dilimi ve yaz saati etkisinden bağımsızdır", () => {
  assert.equal(addDaysToDateKey("2026-03-29", 1), "2026-03-30");
  assert.equal(addDaysToDateKey("2026-10-25", 1), "2026-10-26");
  assert.equal(addDaysToDateKey("2028-02-28", 1), "2028-02-29");
  assert.equal(addDaysToDateKey("2028-02-29", 1), "2028-03-01");
});

test("tarih ve legacy kategori sınırları doğrulanır", () => {
  assert.equal(isTaskDateKey("2026-02-29"), false);
  assert.equal(isTaskDateKey("2028-02-29"), true);
  assert.equal(normalizeTaskCategory("Is"), "İş");
  assert.equal(normalizeTaskCategory("Özel"), "Özel");
});
