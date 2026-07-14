import assert from "node:assert/strict";
import test from "node:test";
import { formatDbTime } from "../src/lib/time.ts";

test("DB timestamptz saati İstanbul saatine çevrilir", () => {
  assert.equal(formatDbTime("2026-07-14T06:00:00.000Z", "00:00"), "09:00");
});

test("time-only değerler saat ve dakika olarak korunur", () => {
  assert.equal(formatDbTime("09:30:00", "00:00"), "09:30");
  assert.equal(formatDbTime("invalid", "08:00"), "08:00");
});
