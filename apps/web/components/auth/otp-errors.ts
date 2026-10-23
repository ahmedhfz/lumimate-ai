// Kod doğrulama (verifyOtp) hatasının türü. Yalnız sunucu kodu reddettiğinde (4xx; ör. otp_expired
// "Token has expired or is invalid") kod alanında "Kod geçersiz…" gösterilir. Hız sınırı (429), ağ hatası
// (AuthRetryableFetchError, status 0/5xx) ve sunucu hatası formda uyarı olur: kullanıcı kodu yanlış girdiğini sanıp
// tekrar tekrar denemesin. Uyarı metni lib/supabase/auth-errors.ts getSafeAuthErrorMessage'dan gelir.

type AuthLikeError = { code?: string; message?: string; status?: number };

export function isRateLimitError(error: AuthLikeError): boolean {
  const signal = `${error.code ?? ""} ${error.message ?? ""}`.toLowerCase();
  return (
    error.status === 429 ||
    signal.includes("rate limit") ||
    signal.includes("rate_limit") ||
    signal.includes("too many")
  );
}

export function isRejectedCodeError(error: AuthLikeError): boolean {
  if (isRateLimitError(error)) return false;
  const status = error.status ?? 0;
  return status >= 400 && status < 500;
}
