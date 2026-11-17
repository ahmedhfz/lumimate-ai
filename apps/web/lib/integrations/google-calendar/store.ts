/**
 * Google Calendar bağlantı deposu: `20261111160100_add_google_calendar_connections.sql` RPC'lerinin sarmalayıcıları.
 * Hepsi kullanıcının çerezli oturumuyla çağrılır (RPC'ler `auth.uid()` ile yalnız oturum sahibinin satırına dokunur;
 * service-role yok). Şifreli metin yalnız `readGoogleCalendarCredentials` ile döner; durum okuması onu hiç taşımaz.
 *
 * DB hatasında yalnız Postgres/PostgREST hata KODU loglanır: `message`/`details` satır içeriği (e-posta, şifreli
 * metin) taşıyabilir.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@lumimate/shared";

export type GoogleCalendarDb = SupabaseClient<Database>;

export type GoogleCalendarConnectionStatus = "not_connected" | "active" | "needs_reauth";
export type GoogleCalendarReauthReason = "invalid_grant" | "scope_missing" | "decrypt_failed";

export type GoogleCalendarStatus = {
  status: GoogleCalendarConnectionStatus;
  email: string | null;
  lastError: GoogleCalendarReauthReason | null;
  scopes: string[];
  connectedAt: string | null;
};

export type GoogleCalendarCredentials = {
  status: "active" | "needs_reauth";
  /** needs_reauth satırda null. */
  ciphertext: string | null;
  keyId: string | null;
  googleSub: string;
  scopes: string[];
};

export class GoogleCalendarStoreError extends Error {
  readonly operation: string;
  readonly dbCode: string | null;

  constructor(operation: string, dbCode: string | null) {
    super(`Google Calendar store operation failed: ${operation}`);
    this.name = "GoogleCalendarStoreError";
    this.operation = operation;
    this.dbCode = dbCode;
  }
}

type RpcError = { code?: unknown } | null | undefined;

function storeError(operation: string, error: RpcError): GoogleCalendarStoreError {
  const dbCode = error && typeof error.code === "string" ? error.code : null;
  console.error("[google-calendar] store_failed", { operation, code: dbCode });
  return new GoogleCalendarStoreError(operation, dbCode);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

const REAUTH_REASONS = new Set<GoogleCalendarReauthReason>(["invalid_grant", "scope_missing", "decrypt_failed"]);

function reauthReason(value: unknown): GoogleCalendarReauthReason | null {
  return typeof value === "string" && REAUTH_REASONS.has(value as GoogleCalendarReauthReason)
    ? (value as GoogleCalendarReauthReason)
    : null;
}

/** `get_google_calendar_status`: şifreli metin içermez. */
export async function readGoogleCalendarStatus(db: GoogleCalendarDb): Promise<GoogleCalendarStatus> {
  const { data, error } = await db.rpc("get_google_calendar_status");
  if (error) throw storeError("get_status", error);
  const row = isRecord(data) ? data : {};
  const status: GoogleCalendarConnectionStatus =
    row.connected === true && row.status === "active"
      ? "active"
      : row.connected === true && row.status === "needs_reauth"
        ? "needs_reauth"
        : "not_connected";
  return {
    status,
    email: status === "not_connected" ? null : stringOrNull(row.email),
    lastError: status === "needs_reauth" ? reauthReason(row.last_error) : null,
    scopes: status === "not_connected" ? [] : stringArray(row.scopes),
    connectedAt: status === "not_connected" ? null : stringOrNull(row.connected_at),
  };
}

/** `get_google_calendar_credentials`: satır yoksa null. */
export async function readGoogleCalendarCredentials(db: GoogleCalendarDb): Promise<GoogleCalendarCredentials | null> {
  const { data, error } = await db.rpc("get_google_calendar_credentials");
  if (error) throw storeError("get_credentials", error);
  if (!isRecord(data)) return null;
  const googleSub = stringOrNull(data.google_sub);
  if (!googleSub || (data.status !== "active" && data.status !== "needs_reauth")) return null;
  const ciphertext = data.status === "active" ? stringOrNull(data.ciphertext) : null;
  return {
    status: data.status,
    ciphertext,
    keyId: ciphertext ? stringOrNull(data.key_id) : null,
    googleSub,
    scopes: stringArray(data.scopes),
  };
}

export async function saveGoogleCalendarConnection(
  db: GoogleCalendarDb,
  input: { googleSub: string; googleEmail: string; scopes: string[]; ciphertext: string; keyId: string },
): Promise<void> {
  const { error } = await db.rpc("save_google_calendar_connection", {
    p_google_sub: input.googleSub,
    p_google_email: input.googleEmail,
    p_scopes: input.scopes,
    p_ciphertext: input.ciphertext,
    p_key_id: input.keyId,
  });
  if (error) throw storeError("save_connection", error);
}

/** Compare-and-swap: yalnız satır hâlâ `expectedCiphertext` ise yazar; değilse false. */
export async function replaceGoogleCalendarToken(
  db: GoogleCalendarDb,
  input: { ciphertext: string; keyId: string; expectedCiphertext: string },
): Promise<boolean> {
  const { data, error } = await db.rpc("replace_google_calendar_token", {
    p_ciphertext: input.ciphertext,
    p_key_id: input.keyId,
    p_expected_ciphertext: input.expectedCiphertext,
  });
  if (error) throw storeError("replace_token", error);
  return data === true;
}

/**
 * Bağlantıyı needs_reauth'a çeker ve token'ı siler. `expectedCiphertext` verilirse yalnız satır hâlâ o şifreli metni
 * taşıyorsa: eski token'la başarısız olan bir istek, kullanıcının arada yeniden bağlanmasıyla gelen token'ı silemez.
 */
export async function markGoogleCalendarNeedsReauth(
  db: GoogleCalendarDb,
  reason: GoogleCalendarReauthReason,
  expectedCiphertext: string | null,
): Promise<void> {
  const { error } = await db.rpc("mark_google_calendar_needs_reauth", {
    p_reason: reason,
    p_expected_ciphertext: expectedCiphertext,
  });
  if (error) throw storeError("mark_needs_reauth", error);
}

/** Plan ve Bugün'ün takvim ayarı: bağlantı durumu ve gösterilecek takvimler (null = birincil, [] = hiçbiri). */
export type GoogleCalendarDisplaySettings = {
  status: GoogleCalendarConnectionStatus;
  calendarIds: string[] | null;
};

/** `get_google_calendar_display_settings` (20261117110000): şifreli metin, e-posta ve kapsam taşımaz. */
export async function readGoogleCalendarDisplaySettings(db: GoogleCalendarDb): Promise<GoogleCalendarDisplaySettings> {
  const { data, error } = await db.rpc("get_google_calendar_display_settings");
  if (error) throw storeError("get_display_settings", error);
  const row = isRecord(data) ? data : {};
  const status: GoogleCalendarConnectionStatus =
    row.connected === true && row.status === "active"
      ? "active"
      : row.connected === true && row.status === "needs_reauth"
        ? "needs_reauth"
        : "not_connected";
  const calendarIds = status !== "not_connected" && Array.isArray(row.calendar_ids) ? stringArray(row.calendar_ids) : null;
  return { status, calendarIds };
}

/** Gösterilecek takvimleri yazar (null = varsayılana dön). Bağlantı satırı yoksa false. */
export async function saveGoogleCalendarDisplayCalendars(
  db: GoogleCalendarDb,
  calendarIds: readonly string[] | null,
): Promise<boolean> {
  const { data, error } = await db.rpc("set_google_calendar_display_calendars", {
    p_calendar_ids: calendarIds === null ? null : [...calendarIds],
  });
  if (error) throw storeError("set_display_calendars", error);
  return data === true;
}

/** Satırı siler; silinecek satır yoksa false. */
export async function deleteGoogleCalendarConnection(db: GoogleCalendarDb): Promise<boolean> {
  const { data, error } = await db.rpc("delete_google_calendar_connection");
  if (error) throw storeError("delete_connection", error);
  return data === true;
}
