type AuthLikeError = {
  code?: string;
  message?: string;
};

export function getSafeAuthErrorMessage(error: AuthLikeError | null | undefined) {
  const code = error?.code?.toLowerCase() ?? "";
  const message = error?.message?.toLowerCase() ?? "";
  const signal = `${code} ${message}`;

  if (signal.includes("invalid login credentials") || signal.includes("invalid credentials")) {
    return "E-posta veya sifre hatali.";
  }

  if (
    signal.includes("email not confirmed") ||
    signal.includes("email not verified") ||
    signal.includes("email_not_confirmed")
  ) {
    return "Lutfen e-posta adresini dogrula.";
  }

  if (
    signal.includes("rate limit") ||
    signal.includes("too many") ||
    signal.includes("over_email_send_rate_limit")
  ) {
    return "Cok fazla deneme yaptin. Biraz sonra tekrar dene.";
  }

  if (
    signal.includes("user already registered") ||
    signal.includes("already registered") ||
    signal.includes("already exists") ||
    signal.includes("user_already_exists")
  ) {
    return "Bu e-posta ile zaten bir hesap var.";
  }

  if (signal.includes("password")) {
    return "Sifre en az 6 karakter olmali.";
  }

  return "Bir sorun olustu. Lutfen tekrar dene.";
}
