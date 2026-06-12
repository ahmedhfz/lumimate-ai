type AuthLikeError = {
  code?: string;
  message?: string;
};

const fallbackMessage = "Bir sorun oluştu. Lütfen tekrar dene.";

export function getSafeAuthErrorMessage(error: AuthLikeError | null | undefined) {
  const code = error?.code?.toLowerCase() ?? "";
  const message = error?.message?.toLowerCase() ?? "";
  const signal = `${code} ${message}`;

  if (signal.includes("invalid login credentials") || signal.includes("invalid credentials")) {
    return "E-posta veya şifre hatalı.";
  }

  if (
    signal.includes("email not confirmed") ||
    signal.includes("email not verified") ||
    signal.includes("email_not_confirmed")
  ) {
    return "Lütfen e-posta adresini doğrula.";
  }

  if (
    signal.includes("rate limit") ||
    signal.includes("too many") ||
    signal.includes("over_email_send_rate_limit")
  ) {
    return "Çok fazla deneme yaptın. Biraz sonra tekrar dene.";
  }

  if (
    signal.includes("user already registered") ||
    signal.includes("already registered") ||
    signal.includes("already exists") ||
    signal.includes("user_already_exists")
  ) {
    return "Bu e-posta ile zaten bir hesap var.";
  }

  return fallbackMessage;
}
