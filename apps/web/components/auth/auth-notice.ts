// Ekranlar arası tek seferlik bildirim (ör. şifre güncellendi → giriş ekranında toast ve e-posta ön dolu).
// URL'ye kişisel veri yazmamak için sekmeye özel sessionStorage kullanılır; okununca silinir.

const storageKey = "lumimate:auth-notice";

export type AuthNotice = { kind: "password-updated"; email?: string };

export function setAuthNotice(notice: AuthNotice) {
  try {
    window.sessionStorage.setItem(storageKey, JSON.stringify(notice));
  } catch {
    // Depolama kapalıysa bildirim gösterilmez; akış etkilenmez.
  }
}

const emailHandoffKey = "lumimate:auth-email";

/** Girişte yazılan e-posta "Şifremi unuttum" ekranına taşınır (prototip: şifre yenileme e-postası ön dolu). */
export function setAuthEmailHandoff(email: string) {
  try {
    window.sessionStorage.setItem(emailHandoffKey, email);
  } catch {
    // Depolama kapalıysa alan boş açılır.
  }
}

export function takeAuthEmailHandoff(): string {
  try {
    const value = window.sessionStorage.getItem(emailHandoffKey) ?? "";
    window.sessionStorage.removeItem(emailHandoffKey);
    return value;
  } catch {
    return "";
  }
}

export function takeAuthNotice(): AuthNotice | null {
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    if (!raw) return null;
    window.sessionStorage.removeItem(storageKey);
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    const { kind, email } = parsed as { kind?: unknown; email?: unknown };
    if (kind !== "password-updated") return null;
    return { kind, email: typeof email === "string" ? email : undefined };
  } catch {
    return null;
  }
}
