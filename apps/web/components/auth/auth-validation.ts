// Giriş ve hesap formlarının istemci doğrulaması (prototip metinleri). Sunucu kuralları Supabase'te:
// en az 6 karakter şifre (supabase/config.toml minimum_password_length), 6 haneli e-posta kodu.

export const MIN_PASSWORD_LENGTH = 6;
/** Şifre gücü göstergesinde "uzun" sayılan uzunluk (öneri; sunucu kuralı değil). */
export const STRONG_PASSWORD_LENGTH = 8;
export const OTP_LENGTH = 6;
/** Kodu yeniden gönderme bekleme süresi (supabase/config.toml [auth.email] max_frequency = 30s). */
export const RESEND_COOLDOWN_SECONDS = 30;

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function emailError(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "E-posta gerekli";
  if (!emailPattern.test(trimmed)) return "Geçerli bir e-posta gir";
  return "";
}

export function passwordError(value: string): string {
  if (!value) return "Şifre gerekli";
  if (value.length < MIN_PASSWORD_LENGTH) return `Şifre en az ${MIN_PASSWORD_LENGTH} karakter olmalı`;
  return "";
}

/** Tekrar alanı: boşsa ya da eşleşmiyorsa hata. Canlı gösterim için `live` yalnız doluyken eşleşmeyi denetler. */
export function confirmError(password: string, confirm: string, live = false): string {
  if (!confirm) return live ? "" : "Şifreyi tekrar yaz";
  return confirm !== password ? "Şifreler eşleşmiyor" : "";
}

export function normalizeCode(value: string): string {
  return value.replace(/\D/g, "").slice(0, OTP_LENGTH);
}

export type PasswordScore = 0 | 1 | 2 | 3;

/**
 * Şifre gücü (prototip): boş 0; en az uzunluğun altındaki şifre geçersiz olduğu için her zaman 1 (Zayıf);
 * geçerliyse 1 + (8+ karakter) + (harf ve rakam birlikte).
 */
export function passwordScore(value: string): PasswordScore {
  if (!value) return 0;
  if (value.length < MIN_PASSWORD_LENGTH) return 1;
  const lettersAndDigits = /[A-Za-zÇĞİÖŞÜçğıöşü]/.test(value) && /\d/.test(value);
  return (1 + (value.length >= STRONG_PASSWORD_LENGTH ? 1 : 0) + (lettersAndDigits ? 1 : 0)) as PasswordScore;
}
