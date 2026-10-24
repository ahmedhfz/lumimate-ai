import assert from "node:assert/strict";
import test from "node:test";

import {
  MIN_PASSWORD_LENGTH,
  passwordError,
  passwordScore,
} from "../../components/auth/auth-validation.ts";

test("passwordScore: boş şifre 0", () => {
  assert.equal(passwordScore(""), 0);
});

test("passwordScore: en az uzunluğun altındaki şifre her zaman Zayıf (1) ve geçersiz", () => {
  for (const value of ["a", "abc12", "12345", "Ab1çğ"]) {
    assert.ok(value.length < MIN_PASSWORD_LENGTH);
    assert.equal(passwordScore(value), 1, value);
    assert.notEqual(passwordError(value), "", value);
  }
});

test("passwordScore: geçerli şifrede uzunluk ve harf+rakam puanı", () => {
  assert.equal(passwordScore("abcdef"), 1);
  assert.equal(passwordScore("123456"), 1);
  assert.equal(passwordScore("abc123"), 2);
  assert.equal(passwordScore("abcdefgh"), 2);
  assert.equal(passwordScore("abcd1234"), 3);
  assert.equal(passwordScore("şifre2026"), 3);
});
