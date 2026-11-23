/**
 * Google hesapları deposu: `20261123100000_google_calendar_multi_account.sql` RPC'lerinin sarmalayıcıları ve hesap
 * listesi üzerindeki saf yardımcılar. Hepsi kullanıcının çerezli oturumuyla çağrılır (RPC'ler `auth.uid()` ile yalnız
 * oturum sahibinin satırlarına dokunur; service-role yok). Başka kullanıcının hesap kimliği verilirse RPC'ler bulunmamış
 * gibi davranır (null / false). Şifreli metin yalnız `readGoogleCalendarAccountCredentials` ile döner; hesap listesi onu
 * hiç taşımaz.
 *
 * DB hatasında yalnız Postgres/PostgREST hata KODU loglanır: `message`/`details` satır içeriği (e-posta, şifreli
 * metin) taşıyabilir. Sınır hataları `GoogleCalendarStoreError.dbCode === "54000"` ile ayırt edilir
 * (`isGoogleCalendarLimitError`).
 *
 * Tek hesap döneminin parametresiz RPC'leri (`get_google_calendar_status` vb.) veritabanında yalnız yayın penceresindeki
 * eski kod için duruyor; uygulama onları çağırmaz.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@lumimate/shared";
import {
  GOOGLE_CALENDAR_CALENDARLIST_READONLY_SCOPE,
  GOOGLE_CALENDAR_EVENTS_SCOPE,
  GOOGLE_TASKS_SCOPE,
} from "./config.ts";
import type {
  GoogleAccountCapabilities,
  GoogleCalendarAccount,
  GoogleCalendarAccountStatus,
  GoogleCalendarAccountView,
  GoogleCalendarReauthReason,
} from "./types.ts";

export type { GoogleCalendarReauthReason } from "./types.ts";

export type GoogleCalendarDb = SupabaseClient<Database>;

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

/** Postgres `54000`: `save_google_calendar_account`'ta hesap sınırı (3), seçim yazmada toplam takvim sınırı (10). */
export const GOOGLE_CALENDAR_LIMIT_DB_CODE = "54000";

export function isGoogleCalendarLimitError(error: unknown): boolean {
  return error instanceof GoogleCalendarStoreError && error.dbCode === GOOGLE_CALENDAR_LIMIT_DB_CODE;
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

function accountStatus(value: unknown): GoogleCalendarAccountStatus | null {
  return value === "active" || value === "needs_reauth" ? value : null;
}

// --- Saf yardımcılar -----------------------------------------------------------------------------------------------

/** Saklanan kapsamlardan izinler. Kullanılabilirlik için ayrıca `status === "active"` gerekir (`canUseGoogleAccount`). */
export function accountCapabilities(scopes: readonly string[]): GoogleAccountCapabilities {
  return {
    calendar: scopes.includes(GOOGLE_CALENDAR_EVENTS_SCOPE) && scopes.includes(GOOGLE_CALENDAR_CALENDARLIST_READONLY_SCOPE),
    tasks: scopes.includes(GOOGLE_TASKS_SCOPE),
  };
}

/** Hesap bu yetenek için şu an kullanılabilir mi: bağlantı etkin ve izin verilmiş. */
export function canUseGoogleAccount(
  account: Pick<GoogleCalendarAccount, "status" | "capabilities">,
  capability: keyof GoogleAccountCapabilities,
): boolean {
  return account.status === "active" && account.capabilities[capability];
}

/**
 * Varsayılan hesap: işaretli olan; yoksa (olmaması gerekir) en eski. Liste boşsa null. Veritabanındaki
 * `google_calendar_default_account_id` ile aynı kural.
 */
export function pickDefaultGoogleAccount<T extends Pick<GoogleCalendarAccount, "id" | "isDefault" | "createdAt">>(
  accounts: readonly T[],
): T | null {
  const marked = accounts.find((account) => account.isDefault);
  if (marked) return marked;
  const sorted = [...accounts].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  return sorted[0] ?? null;
}

/**
 * Hesap kimliğini çözer. Kimlik verilmezse (null/undefined/boş; ör. hesapsız eski asistan kayıtları) varsayılan hesap.
 * Kimlik verilip listede yoksa null: varsayılana DÜŞMEZ (silinmiş ya da başka kullanıcının hesabı).
 */
export function resolveGoogleAccount<T extends Pick<GoogleCalendarAccount, "id" | "isDefault" | "createdAt">>(
  accounts: readonly T[],
  accountId: string | null | undefined,
): T | null {
  if (!accountId) return pickDefaultGoogleAccount(accounts);
  return accounts.find((account) => account.id === accountId) ?? null;
}

/** Bir hesabın Plan/Bugün seçiminin toplam sınıra katkısı: null (birincil takvim) = 1, [] = 0. */
export function displaySelectionCount(calendarIds: readonly string[] | null): number {
  return calendarIds === null ? 1 : calendarIds.length;
}

/** Bütün hesapların seçim toplamı (sınır `GOOGLE_CALENDAR_MAX_DISPLAY_CALENDARS_TOTAL`). */
export function totalDisplaySelection(accounts: readonly Pick<GoogleCalendarAccount, "calendarIds">[]): number {
  return accounts.reduce((sum, account) => sum + displaySelectionCount(account.calendarIds), 0);
}

/** İstemciye giden biçim: googleSub ve ham kapsamlar çıkarılır. */
export function toGoogleCalendarAccountView(account: GoogleCalendarAccount): GoogleCalendarAccountView {
  return {
    id: account.id,
    email: account.email,
    status: account.status,
    lastError: account.lastError,
    isDefault: account.isDefault,
    connectedAt: account.connectedAt,
    capabilities: account.capabilities,
    calendarIds: account.calendarIds,
  };
}

// --- Okuma ----------------------------------------------------------------------------------------------------------

function readAccountRow(row: unknown): GoogleCalendarAccount | null {
  if (!isRecord(row)) return null;
  const id = stringOrNull(row.id);
  const googleSub = stringOrNull(row.google_sub);
  const email = stringOrNull(row.google_email);
  const status = accountStatus(row.status);
  const connectedAt = stringOrNull(row.connected_at);
  const createdAt = stringOrNull(row.created_at);
  if (!id || !googleSub || !email || !status || !connectedAt || !createdAt) return null;
  const scopes = stringArray(row.scopes);
  return {
    id,
    googleSub,
    email,
    status,
    lastError: status === "needs_reauth" ? reauthReason(row.last_error) : null,
    isDefault: row.is_default === true,
    scopes,
    capabilities: accountCapabilities(scopes),
    calendarIds: Array.isArray(row.calendar_ids) ? stringArray(row.calendar_ids) : null,
    connectedAt,
    createdAt,
  };
}

/** `list_google_calendar_accounts`: hesaplar, en eski önce. Hesap yoksa boş dizi. */
export async function listGoogleCalendarAccounts(db: GoogleCalendarDb): Promise<GoogleCalendarAccount[]> {
  const { data, error } = await db.rpc("list_google_calendar_accounts");
  if (error) throw storeError("list_accounts", error);
  if (!Array.isArray(data)) return [];
  return data.map(readAccountRow).filter((account): account is GoogleCalendarAccount => account !== null);
}

export type GoogleCalendarAccountCredentials = {
  /** Çözülen hesap (kimlik verilmediyse varsayılan hesap). */
  accountId: string;
  status: GoogleCalendarAccountStatus;
  /** needs_reauth hesapta null. */
  ciphertext: string | null;
  keyId: string | null;
  googleSub: string;
  email: string;
  isDefault: boolean;
  scopes: string[];
};

/**
 * `get_google_calendar_account_credentials`. `accountId` null → varsayılan hesap. Hesap yoksa (ya da kimlik bu
 * kullanıcının değilse) null.
 */
export async function readGoogleCalendarAccountCredentials(
  db: GoogleCalendarDb,
  accountId: string | null,
): Promise<GoogleCalendarAccountCredentials | null> {
  const { data, error } = await db.rpc("get_google_calendar_account_credentials", { p_account_id: accountId });
  if (error) throw storeError("get_account_credentials", error);
  if (!isRecord(data)) return null;
  const id = stringOrNull(data.id);
  const googleSub = stringOrNull(data.google_sub);
  const status = accountStatus(data.status);
  if (!id || !googleSub || !status) return null;
  const ciphertext = status === "active" ? stringOrNull(data.ciphertext) : null;
  return {
    accountId: id,
    status,
    ciphertext,
    keyId: ciphertext ? stringOrNull(data.key_id) : null,
    googleSub,
    email: stringOrNull(data.google_email) ?? "",
    isDefault: data.is_default === true,
    scopes: stringArray(data.scopes),
  };
}

// --- Yazma ----------------------------------------------------------------------------------------------------------

export type SavedGoogleCalendarAccount = {
  accountId: string;
  /** true: yeni hesap eklendi; false: aynı Google hesabı yeniden bağlandı (seçim ve varsayılanlık korundu). */
  created: boolean;
  isDefault: boolean;
};

/**
 * Upsert (user_id, google_sub). Yeni hesapta sınır doluysa `GoogleCalendarStoreError` (`isGoogleCalendarLimitError`).
 */
export async function saveGoogleCalendarAccount(
  db: GoogleCalendarDb,
  input: { googleSub: string; googleEmail: string; scopes: string[]; ciphertext: string; keyId: string },
): Promise<SavedGoogleCalendarAccount> {
  const { data, error } = await db.rpc("save_google_calendar_account", {
    p_google_sub: input.googleSub,
    p_google_email: input.googleEmail,
    p_scopes: input.scopes,
    p_ciphertext: input.ciphertext,
    p_key_id: input.keyId,
  });
  if (error) throw storeError("save_account", error);
  const accountId = isRecord(data) ? stringOrNull(data.id) : null;
  if (!isRecord(data) || !accountId) throw storeError("save_account", { code: "bad_response" });
  return { accountId, created: data.created === true, isDefault: data.is_default === true };
}

/** Compare-and-swap: yalnız hesap hâlâ active ve `expectedCiphertext` ise yazar; değilse false. */
export async function replaceGoogleCalendarAccountToken(
  db: GoogleCalendarDb,
  accountId: string,
  input: { ciphertext: string; keyId: string; expectedCiphertext: string },
): Promise<boolean> {
  const { data, error } = await db.rpc("replace_google_calendar_account_token", {
    p_account_id: accountId,
    p_ciphertext: input.ciphertext,
    p_key_id: input.keyId,
    p_expected_ciphertext: input.expectedCiphertext,
  });
  if (error) throw storeError("replace_account_token", error);
  return data === true;
}

/**
 * Hesabı needs_reauth'a çeker ve token'ı siler. `expectedCiphertext` verilirse yalnız hesap hâlâ o şifreli metni
 * taşıyorsa: eski token'la başarısız olan bir istek, arada yeniden bağlanmayla gelen token'ı silemez. İşaretlendiyse true.
 */
export async function markGoogleCalendarAccountNeedsReauth(
  db: GoogleCalendarDb,
  accountId: string,
  reason: GoogleCalendarReauthReason,
  expectedCiphertext: string | null,
): Promise<boolean> {
  const { data, error } = await db.rpc("mark_google_calendar_account_needs_reauth", {
    p_account_id: accountId,
    p_reason: reason,
    p_expected_ciphertext: expectedCiphertext,
  });
  if (error) throw storeError("mark_account_needs_reauth", error);
  return data === true;
}

/** Hesabı siler (seçimi de gider); varsayılan hesapsa kalan en eski hesap varsayılan olur. Hesap yoksa false. */
export async function deleteGoogleCalendarAccount(db: GoogleCalendarDb, accountId: string): Promise<boolean> {
  const { data, error } = await db.rpc("delete_google_calendar_account", { p_account_id: accountId });
  if (error) throw storeError("delete_account", error);
  return data === true;
}

/** Varsayılan hesabı değiştirir. Hesap yoksa false. */
export async function setGoogleCalendarDefaultAccount(db: GoogleCalendarDb, accountId: string): Promise<boolean> {
  const { data, error } = await db.rpc("set_google_calendar_default_account", { p_account_id: accountId });
  if (error) throw storeError("set_default_account", error);
  return data === true;
}

/**
 * Hesabın Plan/Bugün seçimini yazar (null = birincil takvim, [] = hiçbiri; çağrı başına en çok 10). Bütün hesapların
 * toplamı 10'u aşarsa `GoogleCalendarStoreError` (`isGoogleCalendarLimitError`); geçersiz kimlik `dbCode` 22023.
 * Hesap yoksa false.
 */
export async function saveGoogleCalendarAccountDisplayCalendars(
  db: GoogleCalendarDb,
  accountId: string,
  calendarIds: readonly string[] | null,
): Promise<boolean> {
  const { data, error } = await db.rpc("set_google_calendar_account_display_calendars", {
    p_account_id: accountId,
    p_calendar_ids: calendarIds === null ? null : [...calendarIds],
  });
  if (error) throw storeError("set_account_display_calendars", error);
  return data === true;
}

export type GoogleCalendarDisplaySelection = {
  accountId: string;
  /** null = birincil takvim, [] = hiçbiri. */
  calendarIds: readonly string[] | null;
};

/**
 * Birden çok hesabın Plan/Bugün seçimini TEK işlemde yazar (Ayarlar panelinin "Kaydet"i: hesaplar arasında takvim
 * taşımak ara toplamda 10'u aşmadan). 1-3 öğe, hesaplar tekil. Listede olmayan hesapların seçimi değişmez ve toplama
 * girer. Sonuç toplamı 10'u aşarsa `GoogleCalendarStoreError` (`isGoogleCalendarLimitError`); biçim hatası `dbCode`
 * 22023. Hesaplardan biri yoksa (ya da başka kullanıcının) hiçbir şey yazılmaz ve false.
 */
export async function saveGoogleCalendarDisplaySelections(
  db: GoogleCalendarDb,
  selections: readonly GoogleCalendarDisplaySelection[],
): Promise<boolean> {
  const { data, error } = await db.rpc("set_google_calendar_display_selections", {
    p_selections: selections.map((selection) => ({
      account_id: selection.accountId,
      calendar_ids: selection.calendarIds === null ? null : [...selection.calendarIds],
    })),
  });
  if (error) throw storeError("set_display_selections", error);
  return data === true;
}
