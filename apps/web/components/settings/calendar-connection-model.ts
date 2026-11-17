// Ayarlar → AI → Bağlantılar: Google Takvim bağlantısının saf modeli (DOM'dan ve ağdan bağımsız, birim testli).
// Sunucu sözleşmesi:
// - GET /api/integrations/google-calendar → { enabled, status, email, lastError }
// - DELETE /api/integrations/google-calendar → { revoked, revokeAttempted, deleted }
// - OAuth dönüşü /dashboard/settings?tab=ai&calendar=<connected|denied|scope_missing|account_mismatch|error>
// Metinler kullanıcıya görünür: kısa, sakin, teknik terimsiz.

export type CalendarConnectionStatus = "not_connected" | "active" | "needs_reauth";

export type CalendarConnection = {
  enabled: boolean;
  status: CalendarConnectionStatus;
  email: string | null;
  /** Sunucunun sabit kodu (needs_reauth nedeni: invalid_grant, scope_missing, decrypt_failed) ya da null. */
  lastError: string | null;
};

const connectionStatuses: readonly CalendarConnectionStatus[] = ["not_connected", "active", "needs_reauth"];

/** Özellik kapalı (ya da sunucuda yok): bölüm hiç gösterilmez. */
export const disabledCalendarConnection: CalendarConnection = {
  enabled: false,
  status: "not_connected",
  email: null,
  lastError: null,
};

/** Bağlantı kesildikten sonraki yerel durum (sunucu kaydı siler). */
export const disconnectedCalendarConnection: CalendarConnection = {
  enabled: true,
  status: "not_connected",
  email: null,
  lastError: null,
};

/**
 * GET cevabını doğrular. Beklenen biçimde değilse null (ekran okuma hatası gösterir; tahmin yazılmaz).
 * Özellik kapalıysa diğer alanlara bakılmaz.
 */
export function parseCalendarConnection(value: unknown): CalendarConnection | null {
  if (typeof value !== "object" || value === null) return null;
  const { enabled, status, email, lastError } = value as Record<string, unknown>;
  if (typeof enabled !== "boolean") return null;
  if (!enabled) return disabledCalendarConnection;
  if (typeof status !== "string" || !connectionStatuses.includes(status as CalendarConnectionStatus)) return null;
  return {
    enabled: true,
    status: status as CalendarConnectionStatus,
    email: typeof email === "string" && email.trim() ? email.trim() : null,
    lastError: typeof lastError === "string" && lastError ? lastError : null,
  };
}

export type CalendarAction = "connect" | "reconnect" | "disconnect";

export type CalendarRowView = {
  /** Satırın ikinci satırı: kısa açıklama, hesap e-postası ya da yeniden bağlanma nedeni. */
  detail: string;
  tone: "neutral" | "warn";
  /**
   * Ekran okuyucuya ikinci satırın önünde okunan durum ("Bağlı: ad@ornek.com"). Görünür metin durumu zaten
   * söylüyorsa null (aynı şey iki kez okunmasın).
   */
  srStatus: string | null;
  action: CalendarAction;
  actionLabel: string;
  /** Düğmenin erişilebilir adı: görünür etiketle başlar (sesle komut verenler görünür adı söyler), sonra hedef. */
  actionName: string;
  /**
   * İkincil, sakin eylem (metin düğme): "yeniden bağlanmalı" durumunda kaydı tamamen kaldırmak isteyen için
   * "Bağlantıyı kaldır" (kesme onayı panelini açar). Diğer durumlarda null.
   */
  secondary: { action: "disconnect"; label: string; name: string } | null;
};

export const calendarServiceName = "Google Takvim";

/** needs_reauth nedeni (sunucunun sabit kodundan). Tanınmayan ya da boş kodda genel cümle. */
export function calendarReauthReason(lastError: string | null): string {
  if (lastError === "invalid_grant") return "Google'daki izin kaldırılmış ya da süresi dolmuş.";
  if (lastError === "scope_missing") return "Takvim izinlerinden biri eksik.";
  return "Bağlantının yenilenmesi gerekiyor.";
}

function actionView(action: CalendarAction): Pick<CalendarRowView, "action" | "actionLabel" | "actionName"> {
  const actionLabel = action === "connect" ? "Bağla" : action === "reconnect" ? "Yeniden bağla" : "Bağlantıyı kes";
  return { action, actionLabel, actionName: `${actionLabel}: ${calendarServiceName}` };
}

export function calendarRowView(connection: CalendarConnection): CalendarRowView {
  if (connection.status === "active") {
    return connection.email
      ? { detail: connection.email, tone: "neutral", srStatus: "Bağlı", ...actionView("disconnect"), secondary: null }
      : { detail: "Bağlı", tone: "neutral", srStatus: null, ...actionView("disconnect"), secondary: null };
  }
  if (connection.status === "needs_reauth") {
    const label = "Bağlantıyı kaldır";
    return {
      detail: calendarReauthReason(connection.lastError),
      tone: "warn",
      srStatus: "Yeniden bağlanmalı",
      ...actionView("reconnect"),
      secondary: { action: "disconnect", label, name: `${label}: ${calendarServiceName}` },
    };
  }
  return {
    detail: "Etkinliklerin Plan ve Bugün'de görünür; Lumi onayınla takvimine yazar.",
    tone: "neutral",
    srStatus: "Bağlı değil",
    ...actionView("connect"),
    secondary: null,
  };
}

// --- OAuth dönüşü ----------------------------------------------------------------------------------------------

export type CalendarReturnOutcome = "connected" | "denied" | "scope_missing" | "account_mismatch" | "error";

const returnOutcomes: readonly CalendarReturnOutcome[] = ["connected", "denied", "scope_missing", "account_mismatch", "error"];

export const calendarReturnParam = "calendar";

/**
 * `?calendar=` dönüş parametresini okur. Parametre yoksa null. Varsa sonucu (tanınmayan değer: null, toast yok) ve
 * parametresi çıkarılmış sorgu dizesini döner; diğer parametreler (ör. `tab=ai`) korunur.
 */
export function readCalendarReturn(search: string): { outcome: CalendarReturnOutcome | null; cleanedSearch: string } | null {
  const params = new URLSearchParams(search);
  if (!params.has(calendarReturnParam)) return null;
  const value = params.get(calendarReturnParam);
  params.delete(calendarReturnParam);
  const rest = params.toString();
  const outcome = returnOutcomes.find((candidate) => candidate === value) ?? null;
  return { outcome, cleanedSearch: rest ? `?${rest}` : "" };
}

/** Toast türü (glass ToastKind'in alt kümesi). */
export type CalendarToastKind = "done" | "info" | "error";

export type CalendarToast = {
  text: string;
  kind: CalendarToastKind;
  /** "Tekrar dene" düğmesi: bağlanma bilgilendirmesini yeniden açar. */
  retry: boolean;
};

export function calendarReturnToast(outcome: CalendarReturnOutcome): CalendarToast {
  switch (outcome) {
    case "connected":
      return { text: "Google Takvim bağlandı", kind: "done", retry: false };
    case "denied":
      return { text: "Bağlantı iptal edildi", kind: "info", retry: false };
    case "scope_missing":
      return { text: "Google Takvim bağlanmadı. İki takvim izni de işaretli olmalı.", kind: "error", retry: true };
    case "account_mismatch":
      return {
        text: "Bağlantı kurulmadı. Google'dan farklı bir LumiMate hesabıyla dönüldü.",
        kind: "error",
        retry: false,
      };
    default:
      return { text: "Google Takvim bağlanamadı", kind: "error", retry: true };
  }
}

/**
 * DELETE cevabından: Google'daki izin kaldırılmaya çalışıldı ama kaldırılamadı mı (kullanıcıya not gerekir). İptal
 * edilecek anahtar yoksa (`revokeAttempted: false`; ör. "yeniden bağlanmalı" durumunda anahtar zaten silinmiş) Google
 * tarafında yapılacak bir şey yoktur, not gösterilmez. Beklenmeyen cevapta not gösterilir (fazladan not, eksik değil).
 */
export function revokeFailedFromResponse(value: unknown): boolean {
  const data = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  if (data.revoked === true) return false;
  return data.revokeAttempted !== false;
}

/**
 * Bağlantı kesilince gösterilen toast. Google'daki izin kaldırılamadıysa (`revokeFailed`) toast bunu da söyler (ekran
 * okuyucu duyurur); ayrıntı ve izinler sayfasının bağlantısı bölümdeki kalıcı nottadır.
 */
export function calendarDisconnectToast(revokeFailed: boolean): CalendarToast {
  return revokeFailed
    ? { text: "Bağlantı kesildi. Google'daki izni de ayrıca kaldır.", kind: "info", retry: false }
    : { text: "Google Takvim bağlantısı kesildi", kind: "done", retry: false };
}

/**
 * Bağlanma adresi yalnız aynı kökene ya da Google'ın hesap sunucusuna (https) gidebilir; başka bir yere
 * (javascript:, http, başka alan adı) gidilmez.
 */
export function isSafeConnectUrl(url: string, origin: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url, origin);
    // javascript:/data: adreslerinin kökeni "null"dır; aynı kökenle eşleşmez.
    if (parsed.origin === origin) return true;
    return parsed.protocol === "https:" && parsed.hostname === "accounts.google.com";
  } catch {
    return false;
  }
}

/** Google hesabındaki üçüncü taraf erişimleri sayfası (izin sunucuda kaldırılamadığında). */
export const googlePermissionsUrl = "https://myaccount.google.com/permissions";
