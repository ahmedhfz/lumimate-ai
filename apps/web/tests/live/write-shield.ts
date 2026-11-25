// Yazma kalkanı: canlı veriyle UI denetiminde tarayıcının yaptığı yazma isteklerini yakalar, kaydeder ve sahte cevap
// döner. Okumalar (GET/HEAD/OPTIONS, okuma RPC'leri, salt-okunur POST uçları) olduğu gibi geçer.
//
// Sınır: kalkan yalnız TARAYICI isteklerini görür. Sunucunun kendisinin yaptığı yazmalar (ör. dashboard layout'unun her
// açılışta çağırdığı idempotent `bootstrap_user`, Google Takvim okurken yenilenen Google token'ı) engellenemez.
// Service worker istekleri için context `serviceWorkers: "block"` ile açılır (fixtures.ts).
//
// Okuma RPC listesi 2026-11-20'de tarandı: apps/web içindeki `.rpc("…")` adları + supabase/migrations içindeki son
// tanımlar. 2026-11-23: çok Google hesabı okumaları eklendi; uygulamanın artık çağırmadığı tek hesap dönemi okumaları
// (`get_google_calendar_status`, `get_google_calendar_credentials`, `get_google_calendar_display_settings`) çıkarıldı.
// Veritabanında duruyorlar; çağrılırlarsa önek kuralıyla geçer ve "listede olmayan okuma" diye işaretlenir. Tüm
// `get_`/`list_` RPC'leri gövdesinde yazma içermiyor; önek dışındaki tek okuma RPC'si
// `calendar_feed_events` (yalnız sunucu, /api/v1/calendar). Yazma RPC'leri: add_*, create_*, delete_*, save_*, set_*,
// upsert_*, ensure_recurring_tasks (Plan/Bugün açılışında tekrar eden görev örneklerini üretir), track_product_event vb.
//
// İki mod (`ShieldRules.mode`):
// - "shield" (varsayılan): yukarıdaki davranış; bütün yazmalar sahte cevapla yutulur. Gerçek hesabın modu budur ve
//   değişmedi.
// - "test-writes": YALNIZ ajan test hesabı için (`test-account/identity.ts` > `assertTestAccount`'tan geçmiş kanıt
//   olmadan kurulamaz). Test hesabının Supabase RPC/tablo/storage yazmaları ve uygulamanın `/api/**` yazmaları gerçekten
//   geçer; her geçen yazmada istek kimliği sabitlenen test hesabıyla karşılaştırılır (Supabase: `Authorization: Bearer`
//   JWT `sub`; uygulama: `sb-*-auth-token` çerezindeki `user.id` ve access token `sub`'ı). Kimlik uyuşmazsa ya da
//   okunamazsa istek KESİLİR (abort), loglanır ve test düşer. Test modunda da kapalı kalanlar: token yenileme/giriş,
//   çıkış, e-posta/parola/telefon değişikliği ve diğer auth yazmaları, edge function'lar, Sentry/Vercel/ürün analitiği
//   (`/api/product-events`, `track_product_event`), sayfa POST'ları, Supabase projesi dışındaki kökenler, spec
//   `allowAi: true` demedikçe model uçları (`/api/ai/**`, `/api/nutrition/**`) ve `allowCalendarDisconnect: true`
//   demedikçe Google Takvim bağlantısını koparan DELETE. Bu modda `allowRpcs`/`allowAppPaths` yok sayılır.

import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import type { BrowserContext, Request, Route } from "@playwright/test";
import { repoRoot } from "./paths.ts";
import { isVerifiedTestAccount, type VerifiedTestAccount } from "./test-account/identity.ts";

export const KNOWN_READ_RPCS: ReadonlySet<string> = new Set([
  "calendar_feed_events",
  "get_ai_usage",
  "get_ai_web_search_usage",
  "get_calendar_feed",
  "get_google_calendar_account_credentials",
  "get_notification_preferences",
  "get_notification_settings",
  "get_nutrition_day",
  "get_nutrition_week",
  "get_task_dashboard_analytics",
  "get_task_reminder_settings",
  "get_weekly_review",
  "list_google_calendar_accounts",
  "list_personal_api_keys",
  "list_tasks_in_date_range",
]);

/** `get_`/`list_` önekli ama listede olmayan bir RPC adında bu parçalar varsa yazma sayılır (ör. get_or_create_x). */
const WRITE_NAME_PART = /(^|_)(or|create|insert|upsert|update|save|set|delete|remove|claim|consume|record|ensure|mark|enqueue|track|bootstrap|archive|restore|revoke|replace|add|stop|complete|report)(_|$)/;

/**
 * Uygulamanın POST olduğu halde salt-okunur uçları (GET değiller çünkü köken denetimi ister):
 * - /api/integrations/google-calendar/events: Plan/Bugün etkinlikleri, veritabanına yazmaz (route başlığı).
 * - /api/integrations/google-calendar/calendars (yalnız POST; PUT seçim kaydeder): takvim listesi.
 */
const READ_ONLY_APP_POSTS = new Set(["/api/integrations/google-calendar/events", "/api/integrations/google-calendar/calendars"]);

/** GET olduğu halde yazan uçlar: Google OAuth dönüşü bağlantıyı kaydeder. */
const WRITING_APP_GETS = new Set(["/api/integrations/google-calendar/callback"]);

/** RPC'nin istek gövdesindeki argümanları (`p_…`). */
export type RpcArgs = Record<string, unknown>;

/**
 * Sahte RPC sonucu: düz değer ya da istek argümanlarından sonuç üreten fonksiyon (ör. silinen görevin kimliğini geri
 * vermek için). `rules.rpcResults` aynı biçimi kabul eder.
 */
export type RpcResultFactory = (args: RpcArgs) => unknown;

/** Sahte satırlarda `user_id` (istemci okumaz; gerçek kimlik yazılmaz). */
const FAKE_USER_ID = "00000000-0000-4000-8000-000000000000";

const text = (value: unknown) => (typeof value === "string" ? value : null);
const finite = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);
const round1 = (value: number) => Math.round(value * 10) / 10;
const idArg = (args: RpcArgs, key: string) => text(args[key]) || randomUUID();
const records = (value: unknown) =>
  Array.isArray(value) ? value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object") : [];

function stamps() {
  const now = new Date().toISOString();
  return { created_at: now, updated_at: now };
}

/** `foods` satırı (upsert_food / save_recipe dönüşü). */
function foodRow(args: RpcArgs, values: { kcal: number; protein_g: number; carbs_g: number; fat_g: number }, extra: Record<string, unknown> = {}) {
  return {
    id: idArg(args, "p_food_id"),
    user_id: FAKE_USER_ID,
    name: text(args.p_name) ?? "",
    aliases: Array.isArray(args.p_aliases) ? args.p_aliases : [],
    barcode: text(args.p_barcode),
    serving_description: text(args.p_serving_description),
    serving_grams: finite(args.p_serving_grams),
    source: text(args.p_source) ?? "manual",
    recipe_servings: null,
    recipe_unit: null,
    recipe_total_grams: null,
    ...values,
    ...stamps(),
    ...extra,
  };
}

/** Tarif: değerler malzemelerin toplamından, porsiyon varsa porsiyon başına (sunucu hesabının yaklaşığı). */
function recipeRow(args: RpcArgs) {
  const ingredients = records(args.p_ingredients);
  const sum = (key: string) => ingredients.reduce((total, item) => total + (finite(item[key]) ?? 0), 0);
  const servings = finite(args.p_servings);
  const totalGrams = finite(args.p_total_grams);
  const per = servings && servings > 0 ? servings : 1;
  return foodRow(
    { ...args, p_food_id: args.p_recipe_id, p_source: "recipe" },
    { kcal: round1(sum("kcal") / per), protein_g: round1(sum("protein_g") / per), carbs_g: round1(sum("carbs_g") / per), fat_g: round1(sum("fat_g") / per) },
    {
      serving_grams: totalGrams !== null ? round1(totalGrams / per) : null,
      recipe_servings: servings,
      recipe_unit: servings !== null ? text(args.p_unit) : null,
      recipe_total_grams: totalGrams,
    },
  );
}

function waterRow(args: RpcArgs, id: string) {
  return { id, user_id: FAKE_USER_ID, logged_on: text(args.p_logged_on), amount_ml: finite(args.p_amount_ml) ?? 0, created_at: stamps().created_at };
}

function mealRows(args: RpcArgs) {
  return records(args.p_items).map((item) => ({
    meal: "snack",
    name: "",
    quantity: null,
    unit: null,
    grams: null,
    kcal: 0,
    protein_g: 0,
    carbs_g: 0,
    fat_g: 0,
    fat_level: null,
    food_id: null,
    source: "manual",
    ...item,
    id: randomUUID(),
    user_id: FAKE_USER_ID,
    eaten_on: text(args.p_eaten_on),
    raw_input: text(args.p_raw_input),
    ...stamps(),
  }));
}

/**
 * Engellenen yazma RPC'lerinin istemcinin beklediği biçimde sahte sonucu (listede yoksa `null`). Liste, dönüş değerini
 * kontrol eden ya da kullanan tarayıcı çağrılarından çıkarıldı (apps/web/lib/features altındaki services, 2026-11-22):
 * `null` alınca "Görev silinemedi" gibi hata gösteren ya da geri al kimliğini kaybeden akışlar. Biçim
 * packages/shared/src/database.types.ts'teki `Returns` tipidir.
 */
const DEFAULT_RPC_RESULTS: Readonly<Record<string, unknown>> = {
  // Plan/Bugün açılışı ve tekrar durdurma: üretilen/silinen örnek sayısı (`typeof data !== "number"` hata sayılır).
  ensure_recurring_tasks: 0,
  stop_task_recurrence: 0,
  // Sil / geri al: görev kimliği döner (`!data` → "Görev silinemedi." / "Görev geri alınamadı.").
  archive_task_with_progress: ((args) => idArg(args, "p_task_id")) satisfies RpcResultFactory,
  restore_task_with_progress: ((args) => idArg(args, "p_task_id")) satisfies RpcResultFactory,
  // Ekle: yeni görevin kimliği (`!data` → "Görev kaydedilemedi."); kuyruk eklemesi kendi kimliğini geri alır.
  create_task_with_label: (() => randomUUID()) satisfies RpcResultFactory,
  create_task_with_id: ((args) => idArg(args, "p_task_id")) satisfies RpcResultFactory,
  // Tekrarlı ekleme: ilk örneğin satırı (`!first?.task_id` hata sayılır).
  create_recurring_task: ((args) => [
    { task_id: randomUUID(), recurrence_id: randomUUID(), occurrence_date: text(args.p_start_date) },
  ]) satisfies RpcResultFactory,
  // Beslenme: dönen satır kullanılır (kütüphane geri al, tarif/kayıtlı öğün kaydı `!data` → hata; su/öğün ekleme
  // dönen kimlikle "Geri al" sunar).
  upsert_food: ((args) =>
    foodRow(args, { kcal: finite(args.p_kcal) ?? 0, protein_g: finite(args.p_protein_g) ?? 0, carbs_g: finite(args.p_carbs_g) ?? 0, fat_g: finite(args.p_fat_g) ?? 0 })) satisfies RpcResultFactory,
  save_recipe: recipeRow satisfies RpcResultFactory,
  save_saved_meal: ((args) => ({ id: idArg(args, "p_saved_meal_id"), user_id: FAKE_USER_ID, name: text(args.p_name) ?? "", ...stamps() })) satisfies RpcResultFactory,
  add_water_log: ((args) => waterRow(args, randomUUID())) satisfies RpcResultFactory,
  add_water_log_with_id: ((args) => waterRow(args, idArg(args, "p_log_id"))) satisfies RpcResultFactory,
  add_meal_entries: mealRows satisfies RpcResultFactory,
};

/** Sahte RPC sonucunu çözer: fonksiyonsa istek argümanlarıyla çağrılır. */
function resolveRpcResult(value: unknown, postData: string | null | undefined) {
  if (typeof value !== "function") return value;
  const parsed = parseJson(postData);
  const args: RpcArgs = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as RpcArgs) : {};
  return (value as RpcResultFactory)(args);
}

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const BODY_LOG_LIMIT = 2_000;

/**
 * Yazma kalkanı logu (JSONL, hiçbir zaman silinmez, satır eklenir). Öncelik:
 * 1. `WRITE_SHIELD_LOG`: açık yol.
 * 2. `LIVE_RUN_ID` (global setup her koşuda üretir, worker'lara geçer): test-results/live/write-shield-<koşu>.jsonl.
 *    Paralel koşular ayrı dosyaya yazar, birbirinin logunu silmez.
 * 3. Global setup'sız kullanım (ör. kök responsive matris): test-results/live/write-shield.jsonl.
 * test-results gitignore'dadır.
 */
export function writeShieldLogPath() {
  if (process.env.WRITE_SHIELD_LOG) return process.env.WRITE_SHIELD_LOG;
  const runId = process.env.LIVE_RUN_ID?.replace(/[^\w.-]/g, "");
  return join(repoRoot(), "test-results", "live", runId ? `write-shield-${runId}.jsonl` : "write-shield.jsonl");
}

/**
 * Test modu logu (geçen, yutulan ve kesilen yazmalar; gövdesiz, sorgu dizgisiz). `TEST_WRITES_LOG` açık yol; yoksa
 * test-results/live/test-writes-<koşu>.jsonl.
 */
export function testWritesLogPath() {
  if (process.env.TEST_WRITES_LOG) return process.env.TEST_WRITES_LOG;
  const runId = process.env.LIVE_RUN_ID?.replace(/[^\w.-]/g, "");
  return join(repoRoot(), "test-results", "live", runId ? `test-writes-${runId}.jsonl` : "test-writes.jsonl");
}

/** Koşu kimliği: sıralanabilir zaman + süreç + kısa rastgele ek (ör. 20261122-101530-4242-a1b2). */
export function newLiveRunId(now = new Date()) {
  const stamp = now.toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-");
  return `${stamp}-${process.pid}-${randomUUID().slice(0, 4)}`;
}

// --- Hata çıktısında gizli veri -----------------------------------------------------------------------------------
//
// `route.fetch()` ağ hatasında Playwright çağrı logunu ("Call log") hata mesajına ekler; log isteğin başlıklarını
// (Authorization: Bearer <access token>, apikey) düz yazar. Test bu hatayla düşerse mesaj konsola ve
// error-context.md'ye gider. Aşağıdakiler mesajı ve yığını yerinde temizler (hata sınıfı korunur, `instanceof` bozulmaz).

const SECRET_HEADER = /(\b(?:authorization|proxy-authorization|apikey|x-api-key|cookie|set-cookie)\b["']?\s*:\s*["']?)[^\r\n"']+/gi;
const SECRET_QUERY = /([?&;\s](?:apikey|access_token|refresh_token|provider_token|token)=)[^&\s"'#]+/gi;
const BEARER = /\b(Bearer)\s+[\w.~+/=-]+/gi;
const JWT = /\beyJ[\w-]{4,}\.[\w-]{4,}\.[\w-]{4,}/g;
const SUPABASE_KEY = /\bsb_(?:publishable|secret)_[\w-]+/g;
const AUTH_COOKIE = /(\bsb-[\w-]+-auth-token(?:-code-verifier)?(?:\.\d+)?=)[^;\s"']+/g;

/** Metindeki token/anahtar değerlerini gizler (başlık adları ve URL'ler kalır). */
export function redactSecrets(value: string) {
  return value
    .replace(SECRET_HEADER, "$1[gizlendi]")
    .replace(SECRET_QUERY, "$1[gizlendi]")
    .replace(BEARER, "$1 [gizlendi]")
    .replace(JWT, "[jwt gizlendi]")
    .replace(SUPABASE_KEY, "[anahtar gizlendi]")
    .replace(AUTH_COOKIE, "$1[gizlendi]");
}

/** Hatanın mesajını, yığınını (ve `cause` zincirini) yerinde temizler; aynı nesneyi döner. */
export function redactError<T>(error: T, depth = 0): T {
  if (typeof error === "string") return redactSecrets(error) as T;
  if (!(error instanceof Error) || depth > 3) return error;
  try {
    error.message = redactSecrets(error.message);
    if (error.stack) error.stack = redactSecrets(error.stack);
    if (error.cause !== undefined) error.cause = redactError(error.cause, depth + 1);
  } catch {
    // Salt-okunur alanlı hata: olduğu gibi kalır.
  }
  return error;
}

/** `route.fetch` ile aynı; hata fırlarsa mesajdaki başlık/token değerleri gizlenmiş olarak yeniden fırlatılır. */
export async function safeRouteFetch(route: Route, options?: Parameters<Route["fetch"]>[0]) {
  try {
    return await route.fetch(options);
  } catch (error) {
    throw redactError(error);
  }
}

const FETCH_GUARDED = Symbol.for("lumimate.liveAudit.routeFetchGuarded");

/**
 * Worker sürecindeki tüm `route.fetch` çağrılarını `safeRouteFetch` davranışına çevirir (Route prototipine bir kez,
 * kalkanın ilk gördüğü route üzerinden). Böylece spec'lerin kendi handler'larındaki düz `route.fetch()` de korunur.
 * Sınır: kalkan hiçbir istek görmeden önce yapılan ilk `route.fetch` korunmaz; açık koruma için `safeRouteFetch`.
 */
function guardRouteFetchErrors(route: Route) {
  type Fetch = (this: Route, ...args: unknown[]) => Promise<unknown>;
  const proto = Object.getPrototypeOf(route) as { fetch?: Fetch; [FETCH_GUARDED]?: true } | null;
  if (!proto || proto[FETCH_GUARDED] || typeof proto.fetch !== "function") return;
  const original = proto.fetch;
  proto.fetch = async function guardedFetch(this: Route, ...args: unknown[]) {
    try {
      return await original.apply(this, args);
    } catch (error) {
      throw redactError(error);
    }
  };
  proto[FETCH_GUARDED] = true;
}

export type ShieldCategory =
  | "supabase-rpc"
  | "supabase-table"
  | "supabase-auth"
  | "supabase-auth-refresh"
  | "supabase-storage"
  | "supabase-functions"
  | "app-ai"
  | "app-api"
  | "app-other"
  /** Test modunda bile kapalı uygulama yazması (ör. Google Takvim bağlantısını koparmak). */
  | "app-guarded"
  | "telemetry"
  | "external"
  /** Test modu: isteğin kimliği sabitlenen test hesabı değil ya da okunamadı; istek kesilir. */
  | "identity";

export type ShieldRequest = {
  method: string;
  url: string;
  headers: Record<string, string>;
  postData?: string | null;
  /**
   * Test modu, uygulama kökeni: istekte `cookie` başlığı yoksa context'in bu URL için gönderdiği çerezler
   * (kalkan doldurur). Başlık varsa o esastır.
   */
  cookies?: ReadonlyArray<{ name: string; value: string }>;
};

export type ShieldMode = "shield" | "test-writes";

export type ShieldRules = {
  /** Denetlenen uygulamanın kökeni (canlı ya da http://localhost:3001). */
  appOrigin: string;
  /** Bilerek geçirilecek yazma RPC'leri (ör. ["ensure_recurring_tasks"]). Yalnız "shield" modunda. */
  allowRpcs?: readonly string[];
  /** Uygulamada bilerek geçirilecek yol önekleri (ör. ["/api/product-events"]). Yalnız "shield" modunda. */
  allowAppPaths?: readonly string[];
  /**
   * Engellenen RPC'lerin sahte sonuçları (varsayılanların üstüne): düz değer ya da `(args) => sonuç`
   * (`RpcResultFactory`; args isteğin JSON gövdesidir).
   */
  rpcResults?: Readonly<Record<string, unknown>>;
  /** Varsayılan "shield" (bugünkü davranış). "test-writes" yalnız doğrulanmış test hesabıyla kurulur. */
  mode?: ShieldMode;
  /** test-writes: geçen her yazmanın taşıması gereken kimlik. Yoksa hiçbir yazma geçmez. */
  expectedUserId?: string;
  /** test-writes: Supabase projesinin kökeni. Yalnız bu kökene yazma geçer; yoksa hiçbiri geçmez. */
  supabaseOrigin?: string;
  /** test-writes: model uçları (para harcar). Varsayılan kapalı. */
  allowAi?: boolean;
  /** test-writes: Google Takvim bağlantısını koparan DELETE. Varsayılan kapalı. */
  allowCalendarDisconnect?: boolean;
};

/** test-writes modunda gerçekten geçen yazma. */
export type PassedWrite = { category: ShieldCategory; rpc?: string; table?: string };

export type ShieldDecision =
  | { action: "allow"; unknownReadRpc?: string; write?: PassedWrite }
  | { action: "block"; category: ShieldCategory; reason: string; rpc?: string; table?: string }
  | { action: "abort"; category: "identity"; reason: string; rpc?: string; table?: string };

export type FakeResponse = { status: number; headers: Record<string, string>; body: string };

function rpcIsRead(name: string, rules: Pick<ShieldRules, "allowRpcs">) {
  if (rules.allowRpcs?.includes(name)) return { allowed: true, unknown: false };
  if (KNOWN_READ_RPCS.has(name)) return { allowed: true, unknown: false };
  if (/^(get|list)_/.test(name) && !WRITE_NAME_PART.test(name.replace(/^(get|list)_/, ""))) {
    return { allowed: true, unknown: true };
  }
  return { allowed: false, unknown: false };
}

/** Saf karar: isteğin geçip geçmeyeceği ve neden (birim testi bunu sınar). */
export function classifyRequest(request: ShieldRequest, rules: ShieldRules): ShieldDecision {
  const mode = rules.mode ?? "shield";
  if (mode === "shield") return classifyShield(request, rules);
  if (mode === "test-writes") return classifyTestWrites(request, rules);
  throw new Error("Bilinmeyen kalkan modu.");
}

/** "shield" modu (varsayılan): bütün yazmalar yutulur. */
function classifyShield(request: ShieldRequest, rules: ShieldRules): ShieldDecision {
  const method = request.method.toUpperCase();
  const url = new URL(request.url);
  const path = url.pathname;
  const app = new URL(rules.appOrigin);
  const isApp = url.origin === app.origin;

  if (READ_METHODS.has(method)) {
    if (isApp && WRITING_APP_GETS.has(path)) {
      return { action: "block", category: "app-api", reason: "GET ama bağlantı kaydeder (OAuth dönüşü)" };
    }
    return { action: "allow" };
  }

  if (isApp) {
    if (path.startsWith("/_vercel/") || path.startsWith("/monitoring")) {
      return { action: "block", category: "telemetry", reason: "analitik/izleme gönderimi" };
    }
    if (method === "POST" && READ_ONLY_APP_POSTS.has(path)) return { action: "allow" };
    if (rules.allowAppPaths?.some((prefix) => path.startsWith(prefix))) return { action: "allow" };
    if (path.startsWith("/api/ai/") || path.startsWith("/api/nutrition/")) {
      return { action: "block", category: "app-ai", reason: "model çağrısı ya da AI verisi yazar (para harcar)" };
    }
    if (path.startsWith("/api/")) return { action: "block", category: "app-api", reason: "uygulama API yazması" };
    return { action: "block", category: "app-other", reason: "sayfaya yazma isteği (form/server action)" };
  }

  if (path.includes("/rest/v1/")) {
    const rpc = path.match(/\/rest\/v1\/rpc\/([^/?]+)/)?.[1];

    if (rpc) {
      const verdict = rpcIsRead(rpc, rules);
      if (verdict.allowed) return verdict.unknown ? { action: "allow", unknownReadRpc: rpc } : { action: "allow" };
      return { action: "block", category: "supabase-rpc", reason: "yazma RPC'si", rpc };
    }

    const table = path.split("/rest/v1/")[1]?.split("/")[0];
    return { action: "block", category: "supabase-table", reason: `tabloya ${method}`, table };
  }

  if (path.includes("/auth/v1/")) {
    if (path.endsWith("/auth/v1/token")) {
      return { action: "block", category: "supabase-auth-refresh", reason: "token yenileme/giriş context'te yapılmaz" };
    }
    return { action: "block", category: "supabase-auth", reason: "auth değişikliği (çıkış, kullanıcı güncelleme vb.)" };
  }

  if (path.includes("/storage/v1/")) {
    if (method === "POST" && /\/storage\/v1\/object\/(sign|list)\//.test(path)) return { action: "allow" };
    return { action: "block", category: "supabase-storage", reason: "dosya yükleme/silme" };
  }

  if (path.includes("/functions/v1/")) {
    return { action: "block", category: "supabase-functions", reason: "edge function çağrısı" };
  }

  if (/(^|\.)sentry\.io$/.test(url.hostname) || url.hostname.includes(".ingest.")) {
    return { action: "block", category: "telemetry", reason: "Sentry gönderimi (canlı projeyi kirletmesin)" };
  }

  return { action: "block", category: "external", reason: "başka kökene yazma isteği" };
}

// --- test-writes modu -------------------------------------------------------------------------------------------

const AUTH_COOKIE_NAME = /^(sb-.+-auth-token)(?:\.(\d+))?$/;
const CALENDAR_CONNECTION_PATH = "/api/integrations/google-calendar";
/** PUT /auth/v1/user gövdesinde bu alanlardan biri varsa hesap kimlik bilgisi değişir: test modunda da kapalı. */
const CREDENTIAL_FIELDS = ["email", "password", "phone"];

function jwtSubject(token: string): string | null {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as Record<string, unknown>;
    return typeof payload.sub === "string" && payload.sub ? payload.sub : null;
  } catch {
    return null;
  }
}

/** Supabase isteği: `Authorization: Bearer <JWT>` ve `sub` = beklenen kimlik. Sorun yoksa `null`, varsa neden. */
function bearerMismatch(request: ShieldRequest, expected: string | undefined): string | null {
  if (!expected) return "beklenen test hesabı kimliği yok";
  const match = header(request, "authorization").match(/^Bearer\s+(\S+)$/i);
  if (!match) return "Authorization başlığı yok ya da Bearer değil";
  const sub = jwtSubject(match[1]);
  if (!sub) return "Bearer token JWT değil ya da sub yok (anon anahtar olabilir)";
  if (sub !== expected) return "Bearer token sabitlenen test hesabına ait değil";
  return null;
}

function parseCookieHeader(value: string) {
  return value
    .split(/;\s*/)
    .map((pair) => {
      const separator = pair.indexOf("=");
      return separator > 0 ? { name: pair.slice(0, separator).trim(), value: pair.slice(separator + 1).trim() } : null;
    })
    .filter((cookie): cookie is { name: string; value: string } => cookie !== null);
}

/** @supabase/ssr oturum çerezinin (parçalı olabilir, `base64-` önekli) kullanıcı kimliği ve access token `sub`'ı. */
function cookieSession(raw: string): { userId: unknown; sub: string | null } | null {
  try {
    const json = raw.startsWith("base64-") ? Buffer.from(raw.slice("base64-".length), "base64url").toString("utf8") : decodeURIComponent(raw);
    const session = JSON.parse(json) as { user?: { id?: unknown }; access_token?: unknown } | null;
    if (!session || typeof session !== "object") return null;
    return { userId: session.user?.id, sub: typeof session.access_token === "string" ? jwtSubject(session.access_token) : null };
  } catch {
    return null;
  }
}

/** Uygulama isteği: `sb-*-auth-token` çerezindeki oturum beklenen kimliğe ait olmalı (bütün oturum çerezleri). */
function cookieMismatch(request: ShieldRequest, expected: string | undefined): string | null {
  if (!expected) return "beklenen test hesabı kimliği yok";
  const cookieHeader = header(request, "cookie");
  const cookies = cookieHeader ? parseCookieHeader(cookieHeader) : (request.cookies ?? []);
  const values = new Map(cookies.map((cookie) => [cookie.name, cookie.value]));
  const keys = new Set<string>();

  for (const name of values.keys()) {
    const match = name.match(AUTH_COOKIE_NAME);
    if (match) keys.add(match[1]);
  }
  if (keys.size === 0) return "oturum çerezi (sb-*-auth-token) yok";

  for (const key of keys) {
    let raw = values.get(key);
    if (raw === undefined) {
      const parts: string[] = [];
      for (let index = 0; values.has(`${key}.${index}`); index += 1) parts.push(values.get(`${key}.${index}`) ?? "");
      raw = parts.join("");
    }
    const session = raw ? cookieSession(raw) : null;
    if (!session) return "oturum çerezi okunamadı";
    if (session.userId !== expected || session.sub !== expected) return "oturum çerezi sabitlenen test hesabına ait değil";
  }

  return null;
}

/** Kimlik denetiminden geçen yazma geçer; geçmeyen kesilir. */
function checked(mismatch: string | null, write: PassedWrite): ShieldDecision {
  if (mismatch === null) return { action: "allow", write };
  return {
    action: "abort",
    category: "identity",
    reason: mismatch,
    ...(write.rpc ? { rpc: write.rpc } : {}),
    ...(write.table ? { table: write.table } : {}),
  };
}

/** "test-writes" modu: test hesabının yazmaları geçer (kimlik denetimiyle), "asla" listesi yine yutulur. */
function classifyTestWrites(request: ShieldRequest, rules: ShieldRules): ShieldDecision {
  const method = request.method.toUpperCase();
  const url = new URL(request.url);
  const path = url.pathname;
  const isApp = url.origin === new URL(rules.appOrigin).origin;
  const supabaseOrigin = rules.supabaseOrigin ? new URL(rules.supabaseOrigin).origin : null;
  const isSupabase = supabaseOrigin !== null && url.origin === supabaseOrigin;
  const expected = rules.expectedUserId;

  if (READ_METHODS.has(method)) {
    if (isApp && WRITING_APP_GETS.has(path)) return checked(cookieMismatch(request, expected), { category: "app-api" });
    return { action: "allow" };
  }

  if (isApp) {
    if (path.startsWith("/_vercel/") || path.startsWith("/monitoring")) {
      return { action: "block", category: "telemetry", reason: "analitik/izleme gönderimi" };
    }
    if (path === "/api/product-events" || path.startsWith("/api/product-events/")) {
      return { action: "block", category: "telemetry", reason: "ürün analitiği (test modunda da kapalı)" };
    }
    if (method === "POST" && READ_ONLY_APP_POSTS.has(path)) return { action: "allow" };
    const isAi = path.startsWith("/api/ai/") || path.startsWith("/api/nutrition/");
    if (isAi && !rules.allowAi) {
      return { action: "block", category: "app-ai", reason: "model çağrısı (para harcar); spec allowAi: true demedikçe kapalı" };
    }
    if (
      method === "DELETE" &&
      (path === CALENDAR_CONNECTION_PATH || path.startsWith(`${CALENDAR_CONNECTION_PATH}/`)) &&
      !rules.allowCalendarDisconnect
    ) {
      return {
        action: "block",
        category: "app-guarded",
        reason: "Google Takvim bağlantısını koparır; spec allowCalendarDisconnect: true demedikçe kapalı",
      };
    }
    if (path.startsWith("/api/")) return checked(cookieMismatch(request, expected), { category: isAi ? "app-ai" : "app-api" });
    return { action: "block", category: "app-other", reason: "sayfaya yazma isteği (test modunda yalnız /api/** geçer)" };
  }

  // Supabase projesi dışındaki kökenler: kalkanın kararı aynen (izin listeleri olmadan); hiçbir yazma geçmez.
  if (!isSupabase) return classifyShield(request, { appOrigin: rules.appOrigin });

  if (path.includes("/rest/v1/")) {
    const rpc = path.match(/\/rest\/v1\/rpc\/([^/?]+)/)?.[1];

    if (rpc) {
      if (rpc === "track_product_event") {
        return { action: "block", category: "telemetry", reason: "ürün analitiği RPC'si (test modunda da kapalı)", rpc };
      }
      const verdict = rpcIsRead(rpc, {});
      if (verdict.allowed) return verdict.unknown ? { action: "allow", unknownReadRpc: rpc } : { action: "allow" };
      return checked(bearerMismatch(request, expected), { category: "supabase-rpc", rpc });
    }

    const table = path.split("/rest/v1/")[1]?.split("/")[0];
    return checked(bearerMismatch(request, expected), { category: "supabase-table", ...(table ? { table } : {}) });
  }

  if (path.includes("/auth/v1/")) {
    if (path.endsWith("/auth/v1/token")) {
      return { action: "block", category: "supabase-auth-refresh", reason: "token yenileme/giriş context'te yapılmaz" };
    }
    if (method === "PUT" && path.endsWith("/auth/v1/user")) {
      const body = parseJson(request.postData);
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return { action: "block", category: "supabase-auth", reason: "kullanıcı güncelleme gövdesi okunamadı" };
      }
      if (CREDENTIAL_FIELDS.some((field) => field in body)) {
        return { action: "block", category: "supabase-auth", reason: "e-posta/parola/telefon değişikliği (test modunda da kapalı)" };
      }
      return checked(bearerMismatch(request, expected), { category: "supabase-auth" });
    }
    return { action: "block", category: "supabase-auth", reason: "auth değişikliği (çıkış, giriş, doğrulama vb.)" };
  }

  if (path.includes("/storage/v1/")) {
    if (method === "POST" && /\/storage\/v1\/object\/(sign|list)\//.test(path)) return { action: "allow" };
    return checked(bearerMismatch(request, expected), { category: "supabase-storage" });
  }

  if (path.includes("/functions/v1/")) {
    return { action: "block", category: "supabase-functions", reason: "edge function çağrısı" };
  }

  return { action: "block", category: "external", reason: "Supabase projesinde tanınmayan yazma ucu" };
}

function parseJson(value: string | null | undefined): unknown {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function eqFilters(url: URL) {
  const filters: Record<string, string> = {};
  for (const [key, value] of url.searchParams) {
    if (value.startsWith("eq.")) filters[key] = value.slice(3);
  }
  return filters;
}

function header(request: ShieldRequest, name: string) {
  return request.headers[name] ?? request.headers[name.toLowerCase()] ?? "";
}

function json(status: number, value: unknown, extra: Record<string, string> = {}): FakeResponse {
  return { status, headers: { "content-type": "application/json; charset=utf-8", ...extra }, body: JSON.stringify(value) };
}

function empty(status: number): FakeResponse {
  return { status, headers: {}, body: "" };
}

/**
 * PostgREST taklidi: `Prefer: return=representation` istenmişse gönderilen satırlar geri yansıtılır (eksik `id`
 * uydurulur, `eq.` süzgeçleri alana yazılır); `.single()` (pgrst.object) tek nesne alır. İstenmemişse boş 201/204.
 */
function fakeTableResponse(request: ShieldRequest, method: string, url: URL): FakeResponse {
  if (!/return=representation/.test(header(request, "prefer"))) return empty(method === "POST" ? 201 : 204);

  const single = /vnd\.pgrst\.object/.test(header(request, "accept"));
  let rows: Record<string, unknown>[] = [];

  if (method !== "DELETE") {
    const parsed = parseJson(request.postData);
    const input = Array.isArray(parsed) ? parsed : parsed && typeof parsed === "object" ? [parsed] : [{}];
    const filters = eqFilters(url);
    rows = input.map((row) => ({ id: randomUUID(), ...filters, ...(row as Record<string, unknown>) }));
  }

  return json(method === "POST" ? 201 : 200, single ? (rows[0] ?? null) : rows);
}

/** Saf: engellenen istek için sahte cevap. */
export function buildFakeResponse(request: ShieldRequest, decision: Extract<ShieldDecision, { action: "block" }>, rules: ShieldRules) {
  const method = request.method.toUpperCase();
  const url = new URL(request.url);
  let fake: FakeResponse;

  switch (decision.category) {
    case "supabase-rpc": {
      const results = { ...DEFAULT_RPC_RESULTS, ...rules.rpcResults };
      fake = json(200, decision.rpc && decision.rpc in results ? (resolveRpcResult(results[decision.rpc], request.postData) ?? null) : null);
      break;
    }
    case "supabase-table":
      fake = fakeTableResponse(request, method, url);
      break;
    case "supabase-auth-refresh":
      // 503 auth-js için "geçici ağ hatası"dır: oturum silinmez, sayfa çevrimdışına da düşmez (HTTP cevabı var).
      fake = json(503, { code: 503, error_code: "live_audit_refresh_blocked", msg: "Yazma kalkanı: context içinde token yenilenmez." });
      break;
    case "supabase-auth":
      if (url.pathname.endsWith("/auth/v1/logout")) {
        fake = empty(204);
      } else if (url.pathname.endsWith("/auth/v1/user")) {
        // Sahte başarı context'teki oturumun kullanıcı nesnesini bozar; açık hata daha dürüst.
        fake = json(422, { code: 422, error_code: "live_audit_write_blocked", msg: "Yazma kalkanı: hesap değişikliği engellendi." });
      } else {
        fake = json(200, {});
      }
      break;
    case "supabase-storage":
      fake = json(200, { Key: url.pathname.split("/storage/v1/object/")[1] ?? "", Id: randomUUID() });
      break;
    case "app-ai":
      // Model sonucu taklit edilemez: istemcilerin zaten ele aldığı JSON hata biçimi (sohbet, haftalık değerlendirme,
      // beslenme ayrıştırma hata/yedek metin gösterir).
      fake = json(503, { error: "Denetim modu: bu istek modele gider, yazma kalkanı engelledi.", code: "live_audit_blocked" });
      break;
    case "app-api":
      fake = json(200, { ok: true, liveAuditBlocked: true });
      break;
    case "app-guarded":
      // Test modu: sahte başarı ajanı yanıltır (bağlantı koptu sanır); açık hata.
      fake = json(403, { error: "Test modu: bu işlem varsayılan olarak kapalı.", code: "live_test_blocked" });
      break;
    case "telemetry":
      fake = json(200, {});
      break;
    default:
      fake = empty(204);
  }

  const origin = header(request, "origin");
  fake.headers = {
    ...fake.headers,
    "x-lumimate-write-shield": "blocked",
    ...(origin
      ? {
          "access-control-allow-origin": origin,
          "access-control-allow-credentials": "true",
          "access-control-expose-headers": "content-range, x-lumimate-write-shield",
          vary: "Origin",
        }
      : {}),
  };

  return fake;
}

export type BlockedWrite = {
  at: string;
  label?: string;
  category: ShieldCategory;
  reason: string;
  method: string;
  url: string;
  rpc?: string;
  table?: string;
  fakeStatus: number;
  /** İstek gövdesi (kısaltılmış). Auth isteklerinde hiç yazılmaz (parola/token taşıyabilir). */
  body?: string;
};

/** test-writes modunda geçen ya da kimlik denetiminde kesilen yazma (gövdesiz; adres sorgu dizgisiz). */
export type ShieldEvent = {
  at: string;
  label?: string;
  decision: "passed" | "aborted";
  category: ShieldCategory;
  reason?: string;
  method: string;
  /** Köken + yol; sorgu dizgisi (ör. `id=eq.<uuid>`) yazılmaz. */
  path: string;
  rpc?: string;
  table?: string;
};

export type WriteShieldOptions = Omit<ShieldRules, "appOrigin" | "expectedUserId" | "supabaseOrigin"> & {
  appOrigin: string;
  /** JSONL log dosyası; `false` kapatır. Varsayılan `WRITE_SHIELD_LOG` ya da test-results/live/write-shield.jsonl. */
  logFile?: string | false;
  /** Log satırlarına eklenecek etiket (ör. test başlığı). */
  label?: string;
  /**
   * Yalnız "test-writes": `assertTestAccount`'un döndürdüğü kanıt. Beklenen kimlik ve Supabase kökeni buradan alınır;
   * elle verilemez. Kanıtsız test-writes kurulmaz.
   */
  testAccount?: VerifiedTestAccount;
};

export type WriteShield = {
  readonly mode: ShieldMode;
  /** Bu context'te yutulan yazmalar. */
  readonly blocked: BlockedWrite[];
  /** Listede olmayan ama `get_`/`list_` önekiyle geçirilen RPC'ler (gözden geçirilmeli). */
  readonly unknownReadRpcs: string[];
  /** test-writes: gerçekten geçen yazmalar. */
  readonly passed: ShieldEvent[];
  /** test-writes: kimlik denetiminde kesilen yazmalar. Boş değilse fixture testi düşürür. */
  readonly violations: ShieldEvent[];
  dispose(): Promise<void>;
};

function bodyForLog(request: Request, category: ShieldCategory) {
  if (category === "supabase-auth" || category === "supabase-auth-refresh") return undefined;
  const body = request.postData();
  if (!body) return undefined;
  return body.length > BODY_LOG_LIMIT ? `${body.slice(0, BODY_LOG_LIMIT)}… (${body.length} karakter)` : body;
}

function pathOnly(rawUrl: string) {
  try {
    const url = new URL(rawUrl);
    return `${url.origin}${url.pathname}`;
  } catch {
    return "[adres okunamadı]";
  }
}

/** Kalkanın kuralları: "shield" seçeneklerden aynen; "test-writes" yalnız doğrulanmış test hesabı kanıtıyla. */
function shieldRules(options: WriteShieldOptions): ShieldRules {
  const mode = options.mode ?? "shield";

  if (mode === "shield") return { ...options, mode: "shield" };

  if (mode !== "test-writes") throw new Error("Bilinmeyen kalkan modu.");
  if (!isVerifiedTestAccount(options.testAccount)) {
    throw new Error("test-writes modu yalnız assertTestAccount'tan geçmiş test hesabıyla kurulur (test-account/identity.ts).");
  }

  return {
    appOrigin: options.appOrigin,
    rpcResults: options.rpcResults,
    mode: "test-writes",
    expectedUserId: options.testAccount.userId,
    supabaseOrigin: new URL(options.testAccount.supabaseUrl).origin,
    allowAi: options.allowAi === true,
    allowCalendarDisconnect: options.allowCalendarDisconnect === true,
  };
}

/**
 * Context'e kalkanı kurar. Kendi `route`'larını ekleyen spec'ler `route.fallback()` kullanmalı: sonra eklenen handler
 * önce çalışır ve `route.continue()` kalkanı atlar.
 */
export async function installWriteShield(context: BrowserContext, options: WriteShieldOptions): Promise<WriteShield> {
  const rules = shieldRules(options);
  const testWrites = rules.mode === "test-writes";
  const appOrigin = new URL(rules.appOrigin).origin;
  const blocked: BlockedWrite[] = [];
  const unknownReadRpcs: string[] = [];
  const passed: ShieldEvent[] = [];
  const violations: ShieldEvent[] = [];
  const logFile = options.logFile === false ? null : options.logFile || (testWrites ? testWritesLogPath() : writeShieldLogPath());

  if (logFile) mkdirSync(dirname(logFile), { recursive: true });

  const appendLog = (entry: unknown) => {
    if (!logFile) return;
    try {
      appendFileSync(logFile, `${JSON.stringify(entry)}\n`);
    } catch {
      // Log yazılamaması isteği geçirmez; kayıt bellekte kalır.
    }
  };

  const handler = async (route: Route, request: Request) => {
    guardRouteFetchErrors(route);
    let decision: ShieldDecision;
    const shieldRequest: ShieldRequest = {
      method: request.method(),
      url: request.url(),
      headers: request.headers(),
      postData: request.postData(),
    };

    try {
      if (testWrites && !("cookie" in shieldRequest.headers) && new URL(shieldRequest.url).origin === appOrigin) {
        // Çerez başlığı görünmüyorsa context'in bu adres için göndereceği çerezlerle denetlenir.
        shieldRequest.cookies = await context.cookies(shieldRequest.url);
      }
      decision = classifyRequest(shieldRequest, rules);
    } catch {
      // Karar verilemeyen yazma geçmez (kapalı başarısızlık).
      if (READ_METHODS.has(shieldRequest.method.toUpperCase())) return route.fallback();
      if (testWrites) {
        const entry: ShieldEvent = {
          at: new Date().toISOString(),
          ...(options.label ? { label: options.label } : {}),
          decision: "aborted",
          category: "identity",
          reason: "karar verilemedi",
          method: shieldRequest.method,
          path: pathOnly(shieldRequest.url),
        };
        violations.push(entry);
        appendLog(entry);
      }
      return route.abort("blockedbyclient");
    }

    if (decision.action === "abort") {
      const entry: ShieldEvent = {
        at: new Date().toISOString(),
        ...(options.label ? { label: options.label } : {}),
        decision: "aborted",
        category: decision.category,
        reason: decision.reason,
        method: shieldRequest.method,
        path: pathOnly(shieldRequest.url),
        ...(decision.rpc ? { rpc: decision.rpc } : {}),
        ...(decision.table ? { table: decision.table } : {}),
      };
      violations.push(entry);
      appendLog(entry);
      return route.abort("blockedbyclient");
    }

    if (decision.action === "allow") {
      if (decision.unknownReadRpc && !unknownReadRpcs.includes(decision.unknownReadRpc)) {
        unknownReadRpcs.push(decision.unknownReadRpc);
      }
      if (decision.write) {
        const entry: ShieldEvent = {
          at: new Date().toISOString(),
          ...(options.label ? { label: options.label } : {}),
          decision: "passed",
          category: decision.write.category,
          method: shieldRequest.method,
          path: pathOnly(shieldRequest.url),
          ...(decision.write.rpc ? { rpc: decision.write.rpc } : {}),
          ...(decision.write.table ? { table: decision.write.table } : {}),
        };
        passed.push(entry);
        appendLog(entry);
      }
      return route.fallback();
    }

    const fake = buildFakeResponse(shieldRequest, decision, rules);
    const entry: BlockedWrite = {
      at: new Date().toISOString(),
      ...(options.label ? { label: options.label } : {}),
      category: decision.category,
      reason: decision.reason,
      method: shieldRequest.method,
      // Test modunda adres sorgu dizgisiz (kimlik içerebilir); kalkan modunda eskisi gibi tam adres.
      url: testWrites ? pathOnly(shieldRequest.url) : shieldRequest.url,
      ...(decision.rpc ? { rpc: decision.rpc } : {}),
      ...(decision.table ? { table: decision.table } : {}),
      fakeStatus: fake.status,
      body: testWrites ? undefined : bodyForLog(request, decision.category),
    };

    blocked.push(entry);
    appendLog(entry);

    return route.fulfill({ status: fake.status, headers: fake.headers, body: fake.body });
  };

  await context.route("**/*", handler);

  return {
    mode: rules.mode ?? "shield",
    blocked,
    unknownReadRpcs,
    passed,
    violations,
    dispose: () => context.unroute("**/*", handler),
  };
}
