import assert from "node:assert/strict";
import test from "node:test";
import {
  daysInMonth,
  firstRecurrenceDate,
  isRecurrenceRuleValid,
  isoWeekdayOf,
  normalizeRecurrenceRule,
  recurrenceMatchesDate,
} from "../src/tasks.ts";

// SQL'deki app_private.recurrence_matches_day / recurrence_occurrence_dates ile aynı sonuçlar (pgTAP testindeki sabit
// tarihler burada da kullanılır).

const rule = (overrides = {}) => ({ kind: "daily", weekdays: [], monthDay: null, endsOn: null, ...overrides });

function datesBetween(value, from, count) {
  const result = [];
  const start = new Date(`${from}T12:00:00Z`);
  for (let index = 0; index < count; index += 1) {
    const date = new Date(start.getTime() + index * 86_400_000);
    const key = date.toISOString().slice(0, 10);
    if (recurrenceMatchesDate(value, key)) result.push(key);
  }
  return result;
}

test("ISO hafta günü Pazartesi 1, Pazar 7'dir", () => {
  assert.equal(isoWeekdayOf("2027-01-04"), 1);
  assert.equal(isoWeekdayOf("2027-01-10"), 7);
  assert.equal(daysInMonth("2027-02-10"), 28);
  assert.equal(daysInMonth("2028-02-10"), 29);
});

test("tür kuralları SQL ile aynı günleri seçer", () => {
  assert.deepEqual(datesBetween(rule(), "2027-01-01", 3), ["2027-01-01", "2027-01-02", "2027-01-03"]);
  assert.deepEqual(datesBetween(rule({ kind: "weekdays" }), "2027-01-04", 7), [
    "2027-01-04",
    "2027-01-05",
    "2027-01-06",
    "2027-01-07",
    "2027-01-08",
  ]);
  assert.deepEqual(datesBetween(rule({ kind: "weekly", weekdays: [1, 3, 5] }), "2027-01-04", 7), [
    "2027-01-04",
    "2027-01-06",
    "2027-01-08",
  ]);
});

test("ayın olmayan günü ayın son gününe düşer", () => {
  assert.deepEqual(datesBetween(rule({ kind: "monthly", monthDay: 31 }), "2027-01-01", 120), [
    "2027-01-31",
    "2027-02-28",
    "2027-03-31",
    "2027-04-30",
  ]);
  assert.deepEqual(datesBetween(rule({ kind: "monthly", monthDay: 30 }), "2028-01-01", 91), [
    "2028-01-30",
    "2028-02-29",
    "2028-03-30",
  ]);
});

test("ilk örnek başlangıçtan sonraki ilk uyan gündür, bitişi aşmaz", () => {
  assert.equal(firstRecurrenceDate(rule(), "2027-01-05"), "2027-01-05");
  // 2027-01-05 Salı: Pazartesi/Çarşamba kuralında ilk gün Çarşamba.
  assert.equal(firstRecurrenceDate(rule({ kind: "weekly", weekdays: [1, 3] }), "2027-01-05"), "2027-01-06");
  // Hafta sonu başlayan hafta içi kuralı Pazartesi başlar.
  assert.equal(firstRecurrenceDate(rule({ kind: "weekdays" }), "2027-01-09"), "2027-01-11");
  assert.equal(firstRecurrenceDate(rule({ kind: "monthly", monthDay: 15 }), "2027-01-16"), "2027-02-15");
  assert.equal(firstRecurrenceDate(rule({ kind: "monthly", monthDay: 31 }), "2027-02-01"), "2027-02-28");
  assert.equal(
    firstRecurrenceDate(rule({ kind: "weekly", weekdays: [5], endsOn: "2027-01-06" }), "2027-01-05"),
    null,
  );
  assert.equal(firstRecurrenceDate(rule({ kind: "weekly", weekdays: [] }), "2027-01-05"), null);
});

test("kural doğrulama ve normalleştirme", () => {
  assert.equal(isRecurrenceRuleValid(rule({ kind: "weekly", weekdays: [] })), false);
  assert.equal(isRecurrenceRuleValid(rule({ kind: "monthly", monthDay: 32 })), false);
  assert.equal(isRecurrenceRuleValid(rule({ kind: "monthly", monthDay: 31 })), true);
  assert.deepEqual(normalizeRecurrenceRule(rule({ kind: "weekly", weekdays: [5, 1, 5, 9], monthDay: 3 })), {
    kind: "weekly",
    weekdays: [1, 5],
    monthDay: null,
    endsOn: null,
  });
  assert.deepEqual(normalizeRecurrenceRule(rule({ kind: "daily", weekdays: [1], monthDay: 4, endsOn: "bozuk" })), {
    kind: "daily",
    weekdays: [],
    monthDay: null,
    endsOn: null,
  });
});
