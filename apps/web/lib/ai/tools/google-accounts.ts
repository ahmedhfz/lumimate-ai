// Asistanın Google hesapları (çok hesap; migration 20261123100000): takvim ve Google Görevler araçlarının ve sohbet
// bağlamının ortak tur durumu.
//
// KARARLAR
//   - Hesap listesi tur başına BİR kez okunur (`snapshot`); araç sunulması, bağlam notu ve araçlar aynı sözü paylaşır.
//     Hesap başına bir `GoogleCalendarAuth` kurulur (erişim anahtarı turda hesap başına bir kez yenilenir); takvim ve
//     görev araçları aynı nesneyi kullanır. Uygulamada tek örnek `APP_GOOGLE_ACCOUNTS`tır.
//   - Bir hesabın "yeniden bağlanmalı" durumu yalnız o hesabı keser: tur içinde `reauth` alan hesap işaretlenir ve turun
//     kalanında o hesap için Google'a gidilmez; diğer hesaplar sürer.
//   - Modele hesap kimliği (UUID) değil tur içi takma ad (`a1`) gider. a1 her zaman varsayılan hesaptır, sonra en eski
//     önce (`ensureAccountAliases`). E-postalar modele gider (kullanıcı kararı 2026-11-23, karar 3: hesapları ayırt
//     edebilsin); bu bizim hesap verimizdir. Takvim/görev İÇERİĞİ ise güvenilmeyen metindir ve ayrı kurallarla gider.
//   - Hesapsız eski kayıtlar (bekleyen kart, geri alma yükü; `accountId` yok) varsayılan hesaba düşer; verilen ama artık
//     olmayan hesap kimliği varsayılana DÜŞMEZ (`resolveGoogleAccount`): silinmiş hesaba ait eylem başka hesaba yazmaz.

import { aliasFor, resolveRef, type RefTable } from "./refs.ts";
import { fail, ok, type Result, type ToolContext, type ToolDb, type ToolError, type TurnState } from "./types.ts";
import { createGoogleCalendarAuth } from "../../integrations/google-calendar/auth.ts";
import { isGoogleCalendarEnabled } from "../../integrations/google-calendar/config.ts";
import {
  canUseGoogleAccount,
  listGoogleCalendarAccounts,
  pickDefaultGoogleAccount,
  resolveGoogleAccount,
} from "../../integrations/google-calendar/store.ts";
import type {
  GoogleAccountCapabilities,
  GoogleCalendarAccount,
  GoogleCalendarAuth,
} from "../../integrations/google-calendar/types.ts";

export type GoogleCapability = keyof GoogleAccountCapabilities;

/** Testte sahte hesap listesi/kimlik verilebilsin diye; uygulama varsayılanları kullanır. */
export type GoogleAccountsDeps = {
  isEnabled: () => boolean;
  listAccounts: (db: ToolDb) => Promise<GoogleCalendarAccount[]>;
  /** `userId` her zaman `ctx.userId`'dir (şifreleme AAD'si oturum sahibine bağlı). */
  createAuth: (db: ToolDb, userId: string, accountId: string) => GoogleCalendarAuth;
};

/** Turun Google hesapları: özellik kapalı, liste okunamadı ya da hesaplar (en eski önce; boş olabilir). */
export type GoogleAccountsSnapshot =
  | { status: "disabled" }
  | { status: "unreadable" }
  | { status: "ready"; accounts: readonly GoogleCalendarAccount[] };

export type GoogleAccounts = {
  /** Tur başına tek okuma; eşzamanlı sorular aynı sözü alır. Hata fırlatmaz. */
  snapshot(ctx: ToolContext): Promise<GoogleAccountsSnapshot>;
  /** Hesabın tur içi kimliği (hesap başına bir kez kurulur). */
  auth(ctx: ToolContext, accountId: string): GoogleCalendarAuth;
  /** Hesap bu yetenek için bu turda kullanılabilir mi: etkin, izin verilmiş ve turda `reauth` almamış. */
  usable(ctx: ToolContext, account: GoogleCalendarAccount, capability: GoogleCapability): boolean;
  /** Hesap bu turda `reauth` aldı: turun kalanında o hesap için Google'a gidilmez. */
  markReauth(ctx: ToolContext, accountId: string): void;
};

type AccountsTurn = {
  snapshot?: Promise<GoogleAccountsSnapshot>;
  auths: Map<string, GoogleCalendarAuth>;
  reauth: Set<string>;
};

const DEFAULT_DEPS: GoogleAccountsDeps = {
  isEnabled: () => isGoogleCalendarEnabled(),
  listAccounts: (db) => listGoogleCalendarAccounts(db),
  createAuth: (db, userId, accountId) => createGoogleCalendarAuth(db, userId, { accountId }),
};

export function createGoogleAccounts(overrides: Partial<GoogleAccountsDeps> = {}): GoogleAccounts {
  const deps: GoogleAccountsDeps = { ...DEFAULT_DEPS, ...overrides };
  const turns = new WeakMap<TurnState, AccountsTurn>();

  function turnState(turn: TurnState): AccountsTurn {
    let state = turns.get(turn);
    if (!state) {
      state = { auths: new Map(), reauth: new Set() };
      turns.set(turn, state);
    }
    return state;
  }

  return {
    snapshot(ctx) {
      const state = turnState(ctx.turn);
      state.snapshot ??= (async (): Promise<GoogleAccountsSnapshot> => {
        if (!deps.isEnabled()) return { status: "disabled" };
        try {
          return { status: "ready", accounts: await deps.listAccounts(ctx.db) };
        } catch (error) {
          console.error("[ai-tools] google.accounts_read_failed", error instanceof Error ? error.name : typeof error);
          return { status: "unreadable" };
        }
      })();
      return state.snapshot;
    },
    auth(ctx, accountId) {
      const state = turnState(ctx.turn);
      let auth = state.auths.get(accountId);
      if (!auth) {
        auth = deps.createAuth(ctx.db, ctx.userId, accountId);
        state.auths.set(accountId, auth);
      }
      return auth;
    },
    usable(ctx, account, capability) {
      return canUseGoogleAccount(account, capability) && !turnState(ctx.turn).reauth.has(account.id);
    },
    markReauth(ctx, accountId) {
      turnState(ctx.turn).reauth.add(accountId);
    },
  };
}

/** Uygulamanın tek örneği: takvim araçları, Google Görevler araçları ve sohbet bağlamı bunu paylaşır. */
export const APP_GOOGLE_ACCOUNTS: GoogleAccounts = createGoogleAccounts();

/** Sohbet route'u için: turun hesap okuması (bağlam notu araçlarla aynı okumayı kullanır). */
export function googleAccountsSnapshot(ctx: ToolContext): Promise<GoogleAccountsSnapshot> {
  return APP_GOOGLE_ACCOUNTS.snapshot(ctx);
}

// =====================================================================================================================
// Sıra ve takma adlar
// =====================================================================================================================

/** Varsayılan hesap önce, sonra liste sırası (en eski önce). */
export function orderedAccounts<T extends GoogleCalendarAccount>(accounts: readonly T[]): T[] {
  const preferred = pickDefaultGoogleAccount(accounts);
  return preferred ? [preferred, ...accounts.filter((account) => account !== preferred)] : [...accounts];
}

/**
 * Hesap takma adlarını kanonik sırayla verir (a1 = varsayılan hesap). Takma ad üreten her yol önce bunu çağırır; böylece
 * hangi araç ya da bağlam önce çalışırsa çalışsın aynı turda aynı hesap aynı adı alır.
 */
export function ensureAccountAliases(refs: RefTable, accounts: readonly GoogleCalendarAccount[]): void {
  for (const account of orderedAccounts(accounts)) aliasFor(refs, "google_account", account.id);
}

export function accountAlias(refs: RefTable, accountId: string): string {
  return aliasFor(refs, "google_account", accountId);
}

/** Modelin verdiği hesap takma adını (a1) bu turun hesabına çevirir. */
export function resolveAccountAlias(
  refs: RefTable,
  alias: string,
  accounts: readonly GoogleCalendarAccount[],
): Result<GoogleCalendarAccount> {
  const resolved = resolveRef(refs, "google_account", alias);
  const account = resolved.ok ? accounts.find((item) => item.id === resolved.value) : undefined;
  if (account) return ok(account);
  return fail("unknown_ref", `${alias} adlı Google hesabı yok; bağlamdaki calendar.accounts'tan (a1 gibi) birini kullan.`);
}

/** Modele giden hesap satırı (bizim verimiz: takma ad, e-posta, varsayılan mı, yenilenmeli mi, Görevler izni var mı). */
export type ModelGoogleAccount = {
  id: string;
  email: string;
  default?: true;
  needsReauth?: true;
  tasks: boolean;
};

export function toModelAccounts(refs: RefTable, accounts: readonly GoogleCalendarAccount[]): ModelGoogleAccount[] {
  ensureAccountAliases(refs, accounts);
  const preferred = pickDefaultGoogleAccount(accounts);
  return orderedAccounts(accounts).map((account) => ({
    id: accountAlias(refs, account.id),
    email: account.email,
    ...(account === preferred ? { default: true as const } : {}),
    ...(canUseGoogleAccount(account, "calendar") ? {} : { needsReauth: true as const }),
    tasks: account.capabilities.tasks,
  }));
}

// =====================================================================================================================
// Saklanan args / geri alma yükündeki hesap
// =====================================================================================================================

/** Saklanan değerin `accountId` alanı: yoksa undefined (eski kayıt → varsayılan hesap), varsa metin. */
export function storedAccountId(stored: unknown): string | undefined {
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return undefined;
  const value = (stored as Record<string, unknown>).accountId;
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

/**
 * Saklanan eylemin hesabı: `accountId` yoksa varsayılan hesap, varsa o hesap (yoksa null: varsayılana düşmez). Liste
 * okunamadıysa ya da özellik kapalıysa null.
 */
export function resolveStoredAccount(
  snapshot: GoogleAccountsSnapshot,
  accountId: string | undefined,
): GoogleCalendarAccount | null {
  if (snapshot.status !== "ready") return null;
  return resolveGoogleAccount(snapshot.accounts, accountId);
}

// =====================================================================================================================
// Ortak hatalar (takvim ve Google Görevler)
// =====================================================================================================================

export const NOT_CONNECTED_ERROR: ToolError = {
  code: "calendar_not_connected",
  message: "Google Takvim bağlı değil; kullanıcı Ayarlar › AI › Bağlantılar'dan bağlayabilir.",
};

export const ACCOUNTS_UNREADABLE_ERROR: ToolError = {
  code: "calendar_unavailable",
  message: "Google Takvim bağlantısının durumu okunamadı; biraz sonra yeniden dene.",
};

export const ACCOUNT_GONE_ERROR: ToolError = {
  code: "google_account_not_found",
  message: "Bu işlemin Google hesabı artık bağlı değil; işlem yapılmadı. İsteği yeniden yaz.",
};

function emailList(accounts: readonly Pick<GoogleCalendarAccount, "email">[]): string {
  return accounts.map((account) => account.email).join(", ");
}

/** Hesap(lar)ın bağlantısı yenilenmeli. E-posta kullanıcının kendi hesabıdır; hangi hesabın yenileneceğini söyler. */
export function reauthError(accounts: readonly Pick<GoogleCalendarAccount, "email">[]): ToolError {
  const which = accounts.length > 0 ? ` (${emailList(accounts)})` : "";
  return {
    code: "calendar_reauth",
    message: `Google Takvim bağlantısının${which} Ayarlar › AI › Bağlantılar'dan yenilenmesi gerekiyor.`,
  };
}

/** Hesapta Google Görevler izni yok (isteğe bağlı kapsam verilmemiş ya da Google'da kaldırılmış). */
export function tasksPermissionError(accounts: readonly Pick<GoogleCalendarAccount, "email">[]): ToolError {
  const which = accounts.length > 0 ? ` (${emailList(accounts)})` : "";
  return {
    code: "google_tasks_no_permission",
    message:
      `Google hesabında${which} Google Görevler izni yok; kullanıcı Ayarlar › AI › Bağlantılar'da hesabın ` +
      "\"Yeniden bağla\" düğmesiyle izin verebilir.",
  };
}
