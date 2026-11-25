// Canlı (gerçek veri) UI denetimleri için kalıcı Supabase oturumu. Tek kaynak: repo dışındaki `session.json`
// (varsayılan `~/.lumimate-oturum/`, `LIVE_SESSION_DIR` ile değişir). Gerçek refresh token YALNIZ bu dosyada ve bu
// modülün yenileme adımında kullanılır; tarayıcı context'lerine giden çerezlerde refresh token geçersiz bir yer
// tutucudur. Böylece hiçbir context (tarayıcıdaki auth-js ya da sunucudaki proxy) oturum ailesini döndüremez; eski
// `auth-state.json`'u öldüren "aynı refresh token'ı birden çok context'in ayrı ayrı yenilemesi" (Supabase reuse
// detection → oturum ailesinin iptali) bu düzende olamaz. Yenileme dosya kilidiyle tek yazıcıya indirgenir, kilit
// alındıktan sonra dosya yeniden okunur ve dönen yeni token'lar hemen dosyaya geri yazılır.
//
// İçerik (token, çerez) hiçbir zaman loglanmaz; hata ve durum mesajları yalnız süre ve dosya yolu taşır.
//
// İki hesap vardır (`LiveAccount`): "real" gerçek kullanıcının oturumu (yazma kalkanıyla, yazmasız denetim) ve "test"
// yalnız ajanlara ait test hesabı (`~/.lumimate-oturum-test/`, `LIVE_TEST_SESSION_DIR` ile değişir). Seçim fonksiyon
// parametresiyle ya da `LIVE_ACCOUNT=real|test` ile yapılır; verilmezse "real" (eski davranışın aynısı). Test
// klasöründe ayrıca `test-account.json` (ilk girişte sabitlenen hesap: `{userId,email,pinnedAt}`) durur; test
// oturumu yalnız bu sabitle eşleşiyor ve gerçek hesabın oturumu değilse kullanılır (`assertLocalTestIdentity`).
// Test modunda yazmaya izin veren tam doğrulama (sunucudaki işaret dahil) `test-account/identity.ts`'tedir.

import { closeSync, existsSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { BrowserContextOptions } from "@playwright/test";
import { combineChunks, createChunks, stringFromBase64URL, stringToBase64URL } from "@supabase/ssr";
import { repoRoot } from "./paths.ts";

export type StorageStateObject = Exclude<BrowserContextOptions["storageState"], string | undefined>;
export type StateCookie = StorageStateObject["cookies"][number];

export const LIVE_APP_ORIGIN = "https://app.lumimateai.com";
export const LOGIN_COMMAND = "npm run session:login";
export const REFRESH_COMMAND = "npm run session:refresh";

export type LiveAccount = "real" | "test";

const ACCOUNT_COMMANDS: Record<LiveAccount, { login: string; refresh: string }> = {
  real: { login: LOGIN_COMMAND, refresh: REFRESH_COMMAND },
  test: { login: "npm run session:login:test", refresh: "npm run session:refresh:test" },
};

export function loginCommand(account: LiveAccount) {
  return ACCOUNT_COMMANDS[account].login;
}

export function refreshCommand(account: LiveAccount) {
  return ACCOUNT_COMMANDS[account].refresh;
}

/** Context çerezlerindeki refresh token. Supabase'de böyle bir token yoktur: yenileme denemesi zararsızca reddedilir. */
export const DISABLED_REFRESH_TOKEN = "lumimate-live-audit-refresh-disabled";

/** Tarama başlangıcında (global setup / `session:refresh`) access token'ın en az bu kadar geçerli olması istenir. */
export const RUN_MIN_REMAINING_MS = 50 * 60_000;
/** Her test context'i açılırken en az bu kadar süre kalmalı; azsa kilitli tek yenileme yapılır (uzun taramalar). */
export const CONTEXT_MIN_REMAINING_MS = 15 * 60_000;

const LOCK_STALE_MS = 45_000;
const LOCK_WAIT_MS = 60_000;
const REFRESH_TIMEOUT_MS = 20_000;
const COOKIE_MAX_AGE_S = 400 * 24 * 60 * 60;
const BASE64_PREFIX = "base64-";
const AUTH_COOKIE_RE = /^(sb-.+-auth-token)(?:\.(\d+))?$/;

export type SupabaseSession = {
  access_token: string;
  refresh_token: string;
  expires_at: number;
  expires_in?: number;
  token_type?: string;
  user: { id: string } & Record<string, unknown>;
} & Record<string, unknown>;

export type SessionRecord = {
  version: 1;
  /** Girişin yapıldığı uygulama kökeni (canlı). */
  appOrigin: string;
  /** Access token'ın `iss` alanından (ör. https://<ref>.supabase.co). */
  supabaseUrl: string;
  /** @supabase/ssr çerez anahtarı (`sb-<ref>-auth-token`, gerekirse `.0`, `.1` parçaları). */
  storageKey: string;
  /** Uygulamanın yazdığı auth çerezinin öznitelikleri (canlı host için aynen kullanılır). */
  cookieDefaults: { path: string; httpOnly: boolean; secure: boolean; sameSite: StateCookie["sameSite"] };
  /** Canlı host'un auth dışı çerezleri (ör. tercih). Google vb. başka alan adlarının çerezleri hiç alınmaz. */
  extraCookies: StateCookie[];
  session: SupabaseSession;
  savedAt: string;
  refreshedAt: string | null;
};

/**
 * "identity": test hesabı kimlik denetimi geçmedi (sabit yok/uyuşmuyor, gerçek hesabın oturumu, sunucu işareti yok).
 * Yeniden denemek düzeltmez; kimlik bilgisi hiçbir zaman mesaja yazılmaz.
 */
export type LiveSessionErrorKind = "missing" | "dead" | "transient" | "config" | "identity";

export class LiveSessionError extends Error {
  kind: LiveSessionErrorKind;

  constructor(message: string, kind: LiveSessionErrorKind) {
    super(message);
    this.name = "LiveSessionError";
    this.kind = kind;
  }
}

/** CLI çıkış kodları (refresh/login/seed/reset aynı tabloyu kullanır). */
export const EXIT_CODES: Record<LiveSessionErrorKind, number> = { missing: 2, dead: 2, transient: 3, config: 4, identity: 5 };

/** `LIVE_ACCOUNT` (boş: "real"). Tanınmayan değer ayar hatasıdır; sessizce gerçek hesaba düşülmez. */
export function liveAccount(value = process.env.LIVE_ACCOUNT): LiveAccount {
  if (!value) return "real";
  if (value === "real" || value === "test") return value;
  throw new LiveSessionError('LIVE_ACCOUNT "real" ya da "test" olmalı.', "config");
}

function realSessionDir() {
  return process.env.LIVE_SESSION_DIR ? resolve(process.env.LIVE_SESSION_DIR) : join(homedir(), ".lumimate-oturum");
}

function testSessionDir() {
  return process.env.LIVE_TEST_SESSION_DIR ? resolve(process.env.LIVE_TEST_SESSION_DIR) : join(homedir(), ".lumimate-oturum-test");
}

/** Karşılaştırma için kanonik yol: varsa gerçek yol (sembolik bağlar çözülür), Windows'ta büyük-küçük harf yok sayılır. */
export function canonicalPath(path: string) {
  let full = resolve(path);
  try {
    full = realpathSync.native(full);
  } catch {
    // Henüz yok: çözülmüş yol yeterli.
  }
  return process.platform === "win32" ? full.toLowerCase() : full;
}

export function sessionPaths(account: LiveAccount = liveAccount()) {
  const dir = account === "test" ? testSessionDir() : realSessionDir();

  if (account === "test" && canonicalPath(dir) === canonicalPath(realSessionDir())) {
    throw new LiveSessionError(
      "Test hesabının klasörü gerçek hesabın klasörüyle aynı olamaz (LIVE_TEST_SESSION_DIR / LIVE_SESSION_DIR).",
      "config",
    );
  }

  return {
    account,
    dir,
    /** Yalnız giriş komutunun kullandığı Chrome profili (Google hesabı burada hatırlanır). */
    profile: join(dir, "chrome-profile"),
    session: join(dir, "session.json"),
    lock: join(dir, "session.lock"),
    /** Türetilmiş Playwright storageState dosyaları (refresh token'sız); `RESPONSIVE_AUTH_STATE` gibi yerlere verilir. */
    liveState: join(dir, "storage-state.live.json"),
    localState: join(dir, "storage-state.local.json"),
    /** Yalnız test hesabı: ilk girişte sabitlenen hesap. */
    pin: join(dir, "test-account.json"),
  };
}

/** Denetim hedefi: `LIVE_BASE_URL` (ör. http://localhost:3001) ya da canlı adres. */
export function liveBaseURL() {
  return process.env.LIVE_BASE_URL || LIVE_APP_ORIGIN;
}

export function isLocalOrigin(url: URL) {
  return url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
}

export function remainingMs(record: SessionRecord, now = Date.now()) {
  return record.session.expires_at * 1000 - now;
}

/** Durum satırı: süre ve dosya; token, e-posta ya da kullanıcı kimliği içermez. */
export function describeRecord(record: SessionRecord, refreshed: boolean, account: LiveAccount = liveAccount()) {
  const minutes = Math.floor(remainingMs(record) / 60_000);
  const subject = account === "test" ? "Test hesabı oturumu" : "Oturum";
  return `${subject} ${refreshed ? "yenilendi" : "geçerli"}: access token ${minutes} dk daha geçerli (${sessionPaths(account).session}).`;
}

// --- Çerez <-> oturum ---------------------------------------------------------------------------------------------

function isSession(value: unknown): value is SupabaseSession {
  if (!value || typeof value !== "object") return false;
  const session = value as Record<string, unknown>;
  const user = session.user as Record<string, unknown> | undefined;

  return (
    typeof session.access_token === "string" &&
    typeof session.refresh_token === "string" &&
    typeof session.expires_at === "number" &&
    Boolean(user) &&
    typeof user?.id === "string"
  );
}

function parseSessionValue(raw: string): SupabaseSession | null {
  try {
    const json = raw.startsWith(BASE64_PREFIX) ? stringFromBase64URL(raw.slice(BASE64_PREFIX.length)) : decodeURIComponent(raw);
    const value: unknown = JSON.parse(json);
    return isSession(value) ? value : null;
  } catch {
    return null;
  }
}

/** @supabase/ssr çerezlerinden (parçalı olabilir) oturumu çözer. */
export async function decodeSessionFromCookies(cookies: Array<Pick<StateCookie, "name" | "value">>) {
  const keys = new Set<string>();

  for (const cookie of cookies) {
    const match = cookie.name.match(AUTH_COOKIE_RE);
    if (match) keys.add(match[1]);
  }

  for (const storageKey of keys) {
    const raw = await combineChunks(storageKey, (name) => cookies.find((cookie) => cookie.name === name)?.value ?? null);
    const session = raw ? parseSessionValue(raw) : null;
    if (session) return { storageKey, session };
  }

  return null;
}

function isAuthCookieName(name: string, storageKey: string) {
  // Parçalar (`.0`, `.1`) ve PKCE doğrulayıcısı (`-code-verifier`) oturumun parçasıdır; ayrıca saklanmaz.
  return name === storageKey || name.startsWith(`${storageKey}.`) || name.startsWith(`${storageKey}-`);
}

/** Uygulamanın kendi yazdığı biçimde (base64url + parçalama) oturum çerezleri. */
export function sessionCookies(
  storageKey: string,
  session: SupabaseSession,
  attributes: Omit<StateCookie, "name" | "value" | "expires">,
): StateCookie[] {
  const encoded = BASE64_PREFIX + stringToBase64URL(JSON.stringify(session));
  const expires = Math.floor(Date.now() / 1000) + COOKIE_MAX_AGE_S;

  return createChunks(storageKey, encoded).map(({ name, value }) => ({ ...attributes, name, value, expires }));
}

/** JWT'nin gövdesi (imza doğrulanmaz; yalnız `sub`/`iss` karşılaştırması için). Okunamazsa boş nesne. */
export function decodeJwtPayload(token: string): Record<string, unknown> {
  try {
    const payload = token.split(".")[1] ?? "";
    return JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function domainMatches(host: string, cookieDomain: string) {
  const domain = cookieDomain.replace(/^\./, "");
  return host === domain || host.endsWith(`.${domain}`);
}

/** Girişte yakalanan tarayıcı çerezlerinden kayıt üretir; uygulama host'una ait olmayan çerezler atılır. */
export async function recordFromCookies(appOrigin: string, cookies: StateCookie[]): Promise<SessionRecord | null> {
  const host = new URL(appOrigin).hostname;
  const appCookies = cookies.filter((cookie) => domainMatches(host, cookie.domain));
  const decoded = await decodeSessionFromCookies(appCookies);

  if (!decoded) return null;

  const { storageKey } = decoded;
  // Google ile girişte ilk oturum Google'ın kendi token'larını da taşıyabilir; uygulama kullanmaz (Google Takvim ayrı
  // OAuth akışıdır), diskte tutulmaz. İlk yenilemeden sonra Supabase bunları zaten döndürmez.
  const session: SupabaseSession = { ...decoded.session };
  delete session.provider_token;
  delete session.provider_refresh_token;
  const iss = decodeJwtPayload(session.access_token).iss;
  const supabaseUrl =
    typeof iss === "string" && /^https?:\/\//.test(iss) ? iss.replace(/\/auth\/v1\/?$/, "") : readEnvValue("NEXT_PUBLIC_SUPABASE_URL");

  if (!supabaseUrl) {
    throw new LiveSessionError("Supabase adresi token'dan ya da NEXT_PUBLIC_SUPABASE_URL'den çıkarılamadı.", "config");
  }

  const authCookie = appCookies.find((cookie) => isAuthCookieName(cookie.name, storageKey));
  const now = new Date().toISOString();

  return {
    version: 1,
    appOrigin: new URL(appOrigin).origin,
    supabaseUrl,
    storageKey,
    cookieDefaults: {
      path: authCookie?.path ?? "/",
      httpOnly: authCookie?.httpOnly ?? false,
      secure: authCookie?.secure ?? false,
      sameSite: authCookie?.sameSite ?? "Lax",
    },
    extraCookies: appCookies.filter((cookie) => !isAuthCookieName(cookie.name, storageKey)),
    session,
    savedAt: now,
    refreshedAt: null,
  };
}

/**
 * Hedef köken için Playwright storageState. Refresh token varsayılan olarak geçersiz yer tutucudur: context'teki
 * istemci ya da sunucu proxy'si token süresi dolunca yenilemeyi denerse Supabase "bulunamadı" der, aile bozulmaz.
 */
export function buildStorageState(
  record: SessionRecord,
  target: URL,
  refreshToken: string = DISABLED_REFRESH_TOKEN,
): StorageStateObject {
  const session: SupabaseSession = { ...record.session, refresh_token: refreshToken };
  const sameHost = target.hostname === new URL(record.appOrigin).hostname;
  const cookies = sessionCookies(record.storageKey, session, {
    domain: target.hostname,
    path: record.cookieDefaults.path,
    httpOnly: record.cookieDefaults.httpOnly,
    secure: target.protocol === "https:" ? record.cookieDefaults.secure : false,
    sameSite: record.cookieDefaults.sameSite,
  });

  return { cookies: [...(sameHost ? record.extraCookies : []), ...cookies], origins: [] };
}

// --- Dosya ve kilit -----------------------------------------------------------------------------------------------

function sleep(ms: number) {
  return new Promise<void>((resolveSleep) => setTimeout(resolveSleep, ms));
}

function sleepSync(ms: number) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function errorCode(error: unknown) {
  return (error as NodeJS.ErrnoException | undefined)?.code;
}

/** Yarım yazılmış dosya okunmasın: geçici dosyaya yaz, yerine taşı (Windows'ta tutulan dosya için birkaç deneme). */
function writeJsonAtomic(file: string, value: unknown) {
  mkdirSync(dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(temp, JSON.stringify(value, null, 2), { mode: 0o600 });

  for (let attempt = 0; ; attempt += 1) {
    try {
      renameSync(temp, file);
      return;
    } catch (error) {
      if (attempt >= 8 || !["EPERM", "EBUSY", "EACCES"].includes(errorCode(error) ?? "")) {
        try {
          unlinkSync(temp);
        } catch {
          // Geçici dosya zaten yok.
        }
        throw error;
      }
      sleepSync(50 * (attempt + 1));
    }
  }
}

function isRecord(value: unknown): value is SessionRecord {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<SessionRecord>;

  return (
    record.version === 1 &&
    typeof record.appOrigin === "string" &&
    typeof record.supabaseUrl === "string" &&
    typeof record.storageKey === "string" &&
    Boolean(record.cookieDefaults) &&
    Array.isArray(record.extraCookies) &&
    isSession(record.session)
  );
}

/**
 * Kaydın kaynağı: hangi hesabın hangi dosyasından okundu (ya da yenilemeyle üretildi). Diskte tutulmaz; yalnız bu
 * süreçte, bu modülün ürettiği nesneler için bilinir. Test modu yalnız test klasöründen gelen kayıtla açılır.
 */
const recordSources = new WeakMap<SessionRecord, { account: LiveAccount; file: string }>();

export function recordSource(record: SessionRecord) {
  return recordSources.get(record);
}

function remember(record: SessionRecord, account: LiveAccount) {
  recordSources.set(record, { account, file: sessionPaths(account).session });
  return record;
}

export function readSessionRecord(account: LiveAccount = liveAccount()): SessionRecord {
  const { session: file } = sessionPaths(account);
  const login = loginCommand(account);

  for (let attempt = 0; ; attempt += 1) {
    if (!existsSync(file)) {
      throw new LiveSessionError(`Kayıtlı oturum yok (${file}). Yeniden giriş gerekli: ${login}`, "missing");
    }

    try {
      const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
      if (isRecord(parsed)) return remember(parsed, account);
      throw new LiveSessionError(`Oturum dosyası tanınmadı (${file}). Yeniden giriş gerekli: ${login}`, "missing");
    } catch (error) {
      if (error instanceof LiveSessionError) throw error;
      // Başka süreç tam o an yerine taşıyor olabilir: kısa bekleyip bir kez daha dene.
      if (attempt < 3) {
        sleepSync(100);
        continue;
      }
      throw new LiveSessionError(`Oturum dosyası okunamadı (${file}). Yeniden giriş gerekli: ${login}`, "missing");
    }
  }
}

async function withSessionLock<T>(account: LiveAccount, run: () => Promise<T>): Promise<T> {
  const { lock } = sessionPaths(account);
  const deadline = Date.now() + LOCK_WAIT_MS;
  mkdirSync(dirname(lock), { recursive: true });

  for (;;) {
    try {
      const fd = openSync(lock, "wx");
      writeFileSync(fd, `${process.pid} ${new Date().toISOString()}\n`);
      closeSync(fd);
      break;
    } catch (error) {
      if (errorCode(error) !== "EEXIST") throw error;

      try {
        // Çöken bir sürecin bıraktığı kilit (yenileme en çok ~20 sn sürer).
        if (Date.now() - statSync(lock).mtimeMs > LOCK_STALE_MS) {
          unlinkSync(lock);
          continue;
        }
      } catch {
        continue;
      }

      if (Date.now() > deadline) {
        throw new LiveSessionError(`Oturum kilidi alınamadı (${lock}); başka bir yenileme takılı kalmış olabilir.`, "transient");
      }

      await sleep(200);
    }
  }

  try {
    return await run();
  } finally {
    try {
      unlinkSync(lock);
    } catch {
      // Kilit zaten kaldırılmış.
    }
  }
}

function writeDerivedStates(record: SessionRecord, account: LiveAccount) {
  const paths = sessionPaths(account);
  writeJsonAtomic(paths.liveState, buildStorageState(record, new URL(record.appOrigin)));
  writeJsonAtomic(paths.localState, buildStorageState(record, new URL("http://localhost")));
}

/** Giriş komutunun kaydı: ana dosya + türetilmiş storageState dosyaları (kilit altında). */
export async function saveSessionRecord(record: SessionRecord, account: LiveAccount = liveAccount()) {
  await withSessionLock(account, async () => {
    writeJsonAtomic(sessionPaths(account).session, record);
    writeDerivedStates(record, account);
  });
}

// --- Yenileme -----------------------------------------------------------------------------------------------------

/** Yalnız istenen anahtar okunur (ör. E2E kimlik bilgileri hiç yüklenmez); değer loglanmaz. */
export function readEnvValue(name: string, files = [join(repoRoot(), ".env.local"), join(repoRoot(), "apps/web/.env.local")]) {
  if (process.env[name]) return process.env[name];

  for (const file of files) {
    if (!existsSync(file)) continue;

    for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
      const separator = line.indexOf("=");
      if (separator <= 0 || line.trim().startsWith("#")) continue;
      if (line.slice(0, separator).trim() !== name) continue;
      const value = line.slice(separator + 1).trim().replace(/^['"]|['"]$/g, "");
      if (value) return value;
    }
  }

  return undefined;
}

export function assertEnvMatchesSession(record: SessionRecord, files?: string[]) {
  const envUrl = readEnvValue("NEXT_PUBLIC_SUPABASE_URL", files);
  if (envUrl && new URL(envUrl).host !== new URL(record.supabaseUrl).host) {
    throw new LiveSessionError(
      "NEXT_PUBLIC_SUPABASE_URL kayıtlı oturumun Supabase projesinden farklı; bu ortamla bu oturum kullanılamaz.",
      "config",
    );
  }
}

async function requestRefresh(record: SessionRecord, account: LiveAccount): Promise<SupabaseSession> {
  const apiKey = readEnvValue("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  if (!apiKey) {
    throw new LiveSessionError("NEXT_PUBLIC_SUPABASE_ANON_KEY bulunamadı (kök ya da apps/web .env.local).", "config");
  }
  assertEnvMatchesSession(record);

  let response: Response;
  try {
    response = await fetch(`${record.supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
      method: "POST",
      headers: { apikey: apiKey, "Content-Type": "application/json", "X-Client-Info": "lumimate-live-session" },
      body: JSON.stringify({ refresh_token: record.session.refresh_token }),
      signal: AbortSignal.timeout(REFRESH_TIMEOUT_MS),
    });
  } catch {
    // İstek sunucuya ulaşmadıysa token kullanılmamıştır; kayıt geçerli kalır.
    throw new LiveSessionError(`Supabase Auth'a ulaşılamadı (ağ/zaman aşımı). Biraz sonra tekrar dene: ${refreshCommand(account)}`, "transient");
  }

  const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;

  if (response.ok && body) {
    const session = {
      ...body,
      expires_at:
        typeof body.expires_at === "number"
          ? body.expires_at
          : Math.floor(Date.now() / 1000) + (typeof body.expires_in === "number" ? body.expires_in : 0),
    };
    if (isSession(session)) return session;
  }

  const code = [body?.error_code, body?.code, body?.error].find((value) => typeof value === "string") ?? `HTTP ${response.status}`;

  if (response.status === 429 || response.status >= 500) {
    throw new LiveSessionError(`Supabase Auth geçici hata verdi (${code}). Biraz sonra tekrar dene: ${refreshCommand(account)}`, "transient");
  }
  if (response.status === 401 && /api key/i.test(String(body?.message ?? body?.msg ?? ""))) {
    throw new LiveSessionError("Supabase API anahtarı reddedildi (NEXT_PUBLIC_SUPABASE_ANON_KEY).", "config");
  }

  throw new LiveSessionError(`Oturum artık geçerli değil (${code}). Yeniden giriş gerekli: ${loginCommand(account)}`, "dead");
}

export type EnsureFreshOptions = {
  /** Kalan süre bundan azsa yenilenir. */
  minRemainingMs?: number;
  /** Süreye bakmadan yenile. */
  force?: boolean;
  /** Türetilmiş storageState dosyalarını da yaz (CLI ve global setup). */
  writeDerived?: boolean;
  /** Hangi hesabın oturumu; verilmezse `LIVE_ACCOUNT` (boşsa "real"). */
  account?: LiveAccount;
};

/**
 * Kayıtlı oturumu geçerli kılar. Gerekirse kilit altında TEK yenileme yapar ve dönen token'ları hemen geri yazar.
 * Kilidi bekleyen süreçler kilidi alınca dosyayı yeniden okur; başkası yenilediyse kendileri yenilemez.
 *
 * Test hesabında yenilemeden ÖNCE yerel kimlik denetimi yapılır (`assertLocalTestIdentity`): test klasörüne yanlışlıkla
 * gerçek hesabın oturumu konmuşsa onun refresh token'ı burada hiç kullanılmaz (aksi halde gerçek oturum ailesi
 * döndürülür ve gerçek oturum ölürdü).
 */
export async function ensureFreshSession(options: EnsureFreshOptions = {}) {
  const account = options.account ?? liveAccount();
  const minRemaining = options.minRemainingMs ?? RUN_MIN_REMAINING_MS;
  const fresh = (record: SessionRecord) => !options.force && remainingMs(record) >= minRemaining;
  const guard = (record: SessionRecord) => {
    if (account === "test") assertLocalTestIdentity(record);
    return record;
  };
  const current = guard(readSessionRecord(account));

  if (fresh(current) && !options.writeDerived) return { record: current, refreshed: false };

  return withSessionLock(account, async () => {
    const latest = guard(readSessionRecord(account));

    if (fresh(latest)) {
      if (options.writeDerived) writeDerivedStates(latest, account);
      return { record: latest, refreshed: false };
    }

    const session = await requestRefresh(latest, account);
    const next: SessionRecord = remember({ ...latest, session, refreshedAt: new Date().toISOString() }, account);
    // Yeni refresh token önce kalıcı olur; eskisi artık kullanılmaz.
    writeJsonAtomic(sessionPaths(account).session, next);
    writeDerivedStates(next, account);
    return { record: next, refreshed: true };
  });
}

export function contextMinRemainingMs() {
  const minutes = Number(process.env.LIVE_SESSION_MIN_MINUTES);
  return Number.isFinite(minutes) && minutes > 0 ? minutes * 60_000 : CONTEXT_MIN_REMAINING_MS;
}

/**
 * Bir test context'i için taze storageState (hedef: `baseURL`, yoksa `LIVE_BASE_URL`/canlı). Yerel hedefte uygulamanın
 * aynı Supabase projesine bağlı olduğu `apps/web/.env.local`'den doğrulanır (farklıysa çerez adı tutmaz).
 */
export async function contextStorageState(baseURL?: string, account: LiveAccount = liveAccount()): Promise<StorageStateObject> {
  const target = new URL(baseURL || liveBaseURL());
  const { record } = await ensureFreshSession({ minRemainingMs: contextMinRemainingMs(), account });

  if (isLocalOrigin(target)) {
    assertEnvMatchesSession(record, [join(repoRoot(), "apps/web/.env.local"), join(repoRoot(), ".env.local")]);
  }

  return buildStorageState(record, target);
}

// --- Test hesabı: sabit ve yerel kimlik denetimi -----------------------------------------------------------------
//
// Kimlikler yalnız karşılaştırılır; hiçbir mesaja, loga ya da çıktıya yazılmaz.

export type TestAccountPin = { userId: string; email: string | null; pinnedAt: string };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isPin(value: unknown): value is TestAccountPin {
  if (!value || typeof value !== "object") return false;
  const pin = value as Partial<TestAccountPin>;
  return (
    typeof pin.userId === "string" &&
    UUID_RE.test(pin.userId) &&
    (pin.email === null || typeof pin.email === "string") &&
    typeof pin.pinnedAt === "string"
  );
}

/** Sabitlenmiş test hesabı. Yoksa ya da bozuksa hata (kapalı başarısızlık). */
export function readTestAccountPin(): TestAccountPin {
  const { pin: file } = sessionPaths("test");

  if (!existsSync(file)) {
    throw new LiveSessionError(
      `Test hesabı sabitlenmemiş (${file} yok). Önce test hesabıyla giriş yap: ${loginCommand("test")}`,
      "identity",
    );
  }

  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (isPin(parsed)) return parsed;
  } catch {
    // Aşağıdaki hata.
  }

  throw new LiveSessionError(`Test hesabı sabit dosyası tanınmadı (${file}); dosyayı elle düzeltme, kullanıcıya sor.`, "identity");
}

/** Yalnız ilk girişte (sabit yokken) yazılır; var olan sabit hiçbir komutla değiştirilmez. */
export function writeTestAccountPin(pin: TestAccountPin) {
  const { pin: file } = sessionPaths("test");
  if (existsSync(file)) throw new LiveSessionError(`Test hesabı zaten sabitlenmiş (${file}).`, "identity");
  writeJsonAtomic(file, pin);
}

/**
 * Oturumun kimliği: `user.id` ile access token'ın `sub`'ı aynı olmalı (biri değiştirilmiş kayıt kullanılmaz).
 * Okunamazsa `null`.
 */
export function sessionUserId(record: Pick<SessionRecord, "session">): string | null {
  const userId = record.session.user?.id;
  const sub = decodeJwtPayload(record.session.access_token).sub;
  if (typeof userId !== "string" || !UUID_RE.test(userId) || sub !== userId) return null;
  return userId;
}

/**
 * Gerçek hesabın kayıtlı oturumundaki kimlik (`~/.lumimate-oturum/session.json`, `LIVE_SESSION_DIR`). Dosya yoksa
 * `null` (karşılaştırılacak bir şey yok). Dosya var ama okunamıyorsa hata: emin olunamayan durumda devam edilmez.
 * Gerçek dosyaya yalnız okunarak bakılır; yenilenmez, yazılmaz, kaynağı işaretlenmez.
 */
export function realAccountIdentities(): Set<string> | null {
  const { session: file } = sessionPaths("real");
  if (!existsSync(file)) return null;

  // Gerçek hesabın yenilemesi dosyayı tam o an yerine taşıyor olabilir: kısa aralıkla birkaç deneme.
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8")) as Partial<SessionRecord> | null;
      const session = parsed?.session as Partial<SupabaseSession> | undefined;
      const ids = new Set<string>();
      if (typeof session?.user?.id === "string") ids.add(session.user.id);
      if (typeof session?.access_token === "string") {
        const sub = decodeJwtPayload(session.access_token).sub;
        if (typeof sub === "string") ids.add(sub);
      }
      if (ids.size > 0) return ids;
    } catch {
      // Yeniden dene; sonunda aşağıdaki hata.
    }
    if (attempt < 3) sleepSync(100);
  }

  throw new LiveSessionError(
    `Gerçek hesabın oturum dosyası okunamadı (${file}); test hesabının gerçek hesap olmadığı doğrulanamıyor.`,
    "identity",
  );
}

/**
 * Yerel kimlik denetimi (ağ yok): (b) oturumun kimliği sabitle aynı, (c) sabit gerçek hesabın kimliği değil.
 * Geçmezse `identity` hatası; mesaj kimlik içermez.
 */
export function assertLocalTestIdentity(record: Pick<SessionRecord, "session">): TestAccountPin {
  const pin = readTestAccountPin();
  const userId = sessionUserId(record);

  if (!userId) {
    throw new LiveSessionError("Test oturumunun kimliği okunamadı (user.id ile token sub'ı tutmuyor).", "identity");
  }
  if (userId !== pin.userId) {
    throw new LiveSessionError(
      `Test oturumu sabitlenen test hesabına ait değil. Doğru hesapla yeniden giriş: ${loginCommand("test")}`,
      "identity",
    );
  }

  const real = realAccountIdentities();
  if (real?.has(pin.userId)) {
    throw new LiveSessionError(
      "Sabitlenen test hesabı gerçek hesabın kendisi. Test modu açılmaz; test klasörünü kullanıcıya sormadan değiştirme.",
      "identity",
    );
  }

  return pin;
}

/**
 * Test hesabı girişinin kimlik kapısı (oturum kaydından ÖNCE çağrılır): giriş gerçek hesabın oturumu değil; sabit
 * varsa onunla aynı hesap, yoksa bu hesap sabitlenir (dönüş `true`). Kimlik ve e-posta yalnız repo dışındaki sabit
 * dosyasına yazılır, ekrana basılmaz.
 */
export function pinTestAccountForLogin(record: Pick<SessionRecord, "session">): boolean {
  const userId = sessionUserId(record);
  if (!userId) throw new LiveSessionError("Girişin kimliği okunamadı; kaydedilmedi.", "identity");

  if (realAccountIdentities()?.has(userId)) {
    throw new LiveSessionError(
      "Bu giriş gerçek hesabın kendisi; test hesabı olarak kaydedilmedi. Açılan pencerede ajan test hesabıyla (atılabilir Gmail) giriş yap.",
      "identity",
    );
  }

  if (existsSync(sessionPaths("test").pin)) {
    if (readTestAccountPin().userId !== userId) {
      throw new LiveSessionError(
        `Bu hesap sabitlenen test hesabı değil; kaydedilmedi. Sabitlenen test hesabıyla yeniden giriş yap: ${loginCommand("test")}`,
        "identity",
      );
    }
    return false;
  }

  const email = record.session.user.email;
  writeTestAccountPin({ userId, email: typeof email === "string" ? email : null, pinnedAt: new Date().toISOString() });
  return true;
}
