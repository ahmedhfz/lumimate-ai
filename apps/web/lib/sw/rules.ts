// Service worker'ın saf kuralları: hangi istek nasıl karşılanır, hangi yanıt önbelleğe girer, önbellek adları ve sürüm
// döngüsü. Tarayıcıya ve worker'a bağımlılığı yoktur (birim testli: tests/unit/service-worker.test.mjs).
//
// Önbellek kapsamı (karar kaydı DECISIONS.md > Teknik, mimari ARCHITECTURE.md > Service Worker):
// - Kabuk: yalnız dashboard sayfalarının HTML'i (oturum kararından geçmiş, 200, yönlendirmesiz, text/html). Giriş,
//   kayıt, kök, API ve yönlendirmeler asla. Anahtar yoldur (sorgusuz); sorgulu adres aynı kabuğu kullanır.
// - Varlık: içerik hash'li `/_next/static/*` (worker'ın kendi paketi hariç), çevrimdışı sayfasının görseli ve açılış
//   introsunun logosu.
// - RSC istekleri, `/api/**`, Supabase ve diğer farklı origin istekleri önbelleğe girmez; veri IndexedDB'dedir
//   (lib/offline). RSC gezinmesi ağsız düşerse yalnız "tam sayfa yükle" cevabı döner (aşağıda `rsc`).

export const CACHE_PREFIX = "lumimate-";
export const META_CACHE = "lumimate-meta";
export const SHARE_CACHE = "lumimate-share";
const PAGES_PREFIX = "lumimate-pages-";
const ASSETS_PREFIX = "lumimate-assets-";

/** Önbellekte iç kayıtların (meta, paylaşılan fotoğraf) yolu; uygulamada böyle bir route yoktur. */
export const INTERNAL_PREFIX = "/__lumimate/";
export const META_PATH = `${INTERNAL_PREFIX}meta`;

export const START_PATH = "/dashboard/today";

/**
 * Oturumda bir kez (sürüm ve kullanıcı başına) arka planda önbelleğe alınan kabuklar: alt gezinmenin hedefleri, Gün
 * Akışı ve Ayarlar. Böylece uygulama yalnız bir kez açılmış olsa da sekmeler çevrimdışı açılır.
 */
export const WARM_PATHS = [
  START_PATH,
  "/dashboard/plan",
  "/dashboard/nutrition",
  "/dashboard/progress",
  "/dashboard/companion",
  "/dashboard/day-flow",
  "/dashboard/settings",
] as const;

/**
 * Çevrimdışı sayfasının görseli (kopuk sinyal kavisleri, 3D; 136 css px, 3x WebP). Sayfa worker'da üretildiği için
 * görsel statik import değil, `public/` altındadır; önbelleğe alınmazsa çevrimdışıyken gelmez (aşağıda ön önbellek).
 */
export const OFFLINE_ART_PATH = "/assets/offline-signal.webp";

/**
 * Açılış introsunun logosu (lib/pre-paint-script.ts LAUNCH_INTRO, globals.css .lm-launch; maskable ikonun zeminsiz
 * ikizi, scripts/generate-pwa-icons.mjs).
 * Ön-boyama betiği yalnız intro oynarken ön yükler; çevrimdışı soğuk açılışta da gelsin diye ön önbellektedir.
 */
export const LAUNCH_LOGO_PATH = "/assets/launch-logo.webp";

/** Kabuk hazır olunca (ısıtmada) önbelleğe alınan küçük dosyalar (çevrimdışı sayfasının görseli, intro logosu). */
export const PRECACHE_PATHS = [OFFLINE_ART_PATH, LAUNCH_LOGO_PATH] as const;

/** Ağ yavaşken önbellekteki kabuğa düşmeden önce beklenen süre. */
export const NAVIGATION_TIMEOUT_MS = 3000;

/** Önbellekte en çok bu kadar yayın tutulur: geçerli + kabuğu olan bir önceki (eski kabuk eski parçalarıyla açılsın). */
export const KEPT_BUILDS = 2;

const SAFE_BUILD = /^[A-Za-z0-9._-]{1,64}$/u;

/** Yayın kimliği önbellek adına girer; beklenmeyen karakter atılır. */
export function normalizeBuild(build: string | undefined | null): string {
  const value = (build ?? "").trim();
  if (SAFE_BUILD.test(value)) return value;
  const cleaned = value.replace(/[^A-Za-z0-9._-]+/gu, "").slice(0, 64);
  return cleaned || "dev";
}

export function pagesCacheName(build: string): string {
  return `${PAGES_PREFIX}${build}`;
}

export function assetsCacheName(build: string): string {
  return `${ASSETS_PREFIX}${build}`;
}

export type CacheKind = "pages" | "assets";

/** Önbellek adı bu worker'ın sürümlü önbelleklerinden biriyse türü ve yayını. */
export function parseCacheName(name: string): { kind: CacheKind; build: string } | null {
  if (name.startsWith(PAGES_PREFIX)) return { kind: "pages", build: name.slice(PAGES_PREFIX.length) };
  if (name.startsWith(ASSETS_PREFIX)) return { kind: "assets", build: name.slice(ASSETS_PREFIX.length) };
  return null;
}

export function isAppCache(name: string): boolean {
  return name.startsWith(CACHE_PREFIX);
}

/** Bir sonraki yayın listesi: geçerli başta, tekrarsız. */
export function nextBuildList(previous: readonly string[], current: string): string[] {
  return [current, ...previous.filter((build) => build !== current)].slice(0, 8);
}

/** Tutulmayan yayınların sürümlü önbellekleri (meta ve paylaşım önbelleğine dokunulmaz). */
export function staleCacheNames(names: readonly string[], keep: ReadonlySet<string>): string[] {
  return names.filter((name) => {
    const parsed = parseCacheName(name);
    return parsed !== null && !keep.has(parsed.build);
  });
}

// ---------- İstekler ----------

/** Eski bağlantılar: sunucu İlerleme'ye yönlendirir, kabuk değildir. */
const LEGACY_REDIRECT_PATHS = new Set(["/dashboard/reports", "/dashboard/streak", "/dashboard/suggestions"]);

/** Girişten dönülen ya da oturum kuran sayfalar: buradan gelen gezinmede önbellekteki kabuk kullanılmaz. */
const AUTH_PATH_PREFIXES = ["/login", "/signup", "/auth/", "/verify-email", "/forgot-password", "/reset-password", "/onboarding"];

function trimTrailingSlash(pathname: string) {
  return pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
}

export function isShellPath(pathname: string): boolean {
  const path = trimTrailingSlash(pathname);
  return path.startsWith("/dashboard/") && !LEGACY_REDIRECT_PATHS.has(path);
}

/** Kabuğun önbellek anahtarı: origin + yol (sorgu ve parça yok). */
export function shellKey(url: URL): string {
  return `${url.origin}${trimTrailingSlash(url.pathname)}`;
}

/**
 * Yanıt kabuk olarak saklanabilir mi (adres tarafı): yalnız sorgusuz dashboard adresi. Sorgulu adresin sunucu çizimi
 * sorguya göre değişebilir (ör. Beslenme `?view=week`); onu sorgusuz anahtara yazmak başka adreste yanlış kabuk açardı.
 */
export function canStoreShell(url: URL): boolean {
  return isShellPath(url.pathname) && url.search === "" && !url.pathname.endsWith("/");
}

export function isAssetPath(pathname: string): boolean {
  if (pathname.startsWith("/_next/static/")) return !pathname.startsWith("/_next/static/service-worker/");
  return (PRECACHE_PATHS as readonly string[]).includes(pathname);
}

type HeadersLike = { get(name: string): string | null };

export type RequestInfoLike = {
  url: string;
  method: string;
  mode: string;
  headers: HeadersLike;
};

/**
 * - `share-post` / `share-get`: paylaş menüsü (`/share`); ağ gerekmeden çözülür.
 * - `shell`: dashboard sayfası gezinmesi (ağ önce, kısa beklemeden sonra ya da ağsızken önbellekteki kabuk).
 * - `page`: diğer aynı origin sayfa gezinmesi (ağ; düşerse çevrimdışı sayfası). Önbelleğe girmez.
 * - `rsc`: Next istemci gezinmesi (RSC; önceden yükleme değil). Ağa gider; ağsız düşerse tam sayfa yüklemesine
 *   dönülsün diye RSC olmayan bir cevap verilir (önbellek yok).
 * - `asset`: hash'li statik dosya (önbellek önce).
 * - `pass`: worker karışmaz (farklı origin, API, POST, HEAD, önceden yükleme…).
 */
export type RequestKind = "share-post" | "share-get" | "shell" | "page" | "rsc" | "asset" | "pass";

export function classifyRequest(request: RequestInfoLike, origin: string): RequestKind {
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return "pass";
  }
  if (url.origin !== origin) return "pass";
  const path = trimTrailingSlash(url.pathname);
  const method = request.method.toUpperCase();

  if (path === "/share") {
    if (method === "POST") return "share-post";
    if (method === "GET" && request.mode === "navigate") return "share-get";
    return "pass";
  }
  if (method !== "GET") return "pass";
  if (path.startsWith("/api/") || path === "/api" || path.startsWith(INTERNAL_PREFIX)) return "pass";

  if (request.mode === "navigate") return isShellPath(path) ? "shell" : "page";

  const rsc = request.headers.get("rsc") === "1" || url.searchParams.has("_rsc");
  if (rsc) {
    const prefetch = request.headers.get("next-router-prefetch") || request.headers.get("next-router-segment-prefetch");
    return prefetch ? "pass" : "rsc";
  }
  if (isAssetPath(url.pathname)) return "asset";
  return "pass";
}

/**
 * Gezinmeden önce gelinen sayfa önbellekteki kabuğu kullanmaya izin veriyor mu: başka siteden (ör. Google girişi
 * dönüşü) ya da giriş/kayıt sayfalarından gelen gezinmede kabuk gösterilmez; yeni oturum başka hesabın olabilir.
 */
export function allowsCacheFallback(referrer: string, origin: string): boolean {
  if (!referrer || referrer === "about:client" || referrer === "no-referrer") return true;
  let url: URL;
  try {
    url = new URL(referrer);
  } catch {
    return false;
  }
  if (url.origin !== origin) return false;
  const path = url.pathname;
  return !AUTH_PATH_PREFIXES.some((prefix) =>
    prefix.endsWith("/") ? path.startsWith(prefix) : path === prefix || path.startsWith(`${prefix}/`),
  );
}

// ---------- Yanıtlar ----------

type ResponseInfoLike = {
  status: number;
  type: string;
  redirected: boolean;
  headers: HeadersLike;
};

const SAME_ORIGIN_TYPES = new Set(["basic", "default"]);

/** Kabuk olarak saklanabilir: 200, aynı origin, yönlendirmesiz, HTML. Yönlendirme (oturum yok) asla. */
export function isStorableShellResponse(response: ResponseInfoLike): boolean {
  if (response.status !== 200 || response.redirected || !SAME_ORIGIN_TYPES.has(response.type)) return false;
  return (response.headers.get("content-type") ?? "").toLowerCase().startsWith("text/html");
}

export function isStorableAssetResponse(response: ResponseInfoLike): boolean {
  return response.status === 200 && !response.redirected && SAME_ORIGIN_TYPES.has(response.type);
}

/** Saklanan kabukta tutulan başlıklar (güvenlik başlıkları kabukla birlikte kalır; çerez zaten görünmez). */
export const KEPT_SHELL_HEADERS = [
  "content-type",
  "content-security-policy",
  "content-security-policy-report-only",
  "x-frame-options",
  "x-content-type-options",
  "referrer-policy",
  "permissions-policy",
] as const;

// ---------- HTML'deki statik dosyalar ----------

const ASSET_PATTERN = /(?:\/_next\/static\/|(?<![\w/])static\/(?:chunks|media|css)\/)[A-Za-z0-9_\-./~%@]+/gu;
const MAX_ASSETS_PER_PAGE = 300;

/**
 * Kabuk HTML'indeki statik dosya yolları (script, stil, font ön yüklemesi ve RSC yükündeki istemci parçaları). Önbellek
 * ısıtılırken sayfanın çevrimdışı açılması için gereken parçalar bu listeyle indirilir. Sıra korunur, tekrar yoktur.
 */
export function extractAssetPaths(html: string): string[] {
  const seen = new Set<string>();
  for (const match of html.matchAll(ASSET_PATTERN)) {
    let path = match[0].replace(/\\+$/u, "").replace(/[.,]+$/u, "");
    if (!path.startsWith("/")) path = `/_next/${path}`;
    if (!isAssetPath(path) || path.includes("..")) continue;
    seen.add(path);
    if (seen.size >= MAX_ASSETS_PER_PAGE) break;
  }
  return [...seen];
}

// ---------- Mesajlar ----------

/**
 * Sayfa → worker. Worker paketine derleme değerleri gömülmediği için yayın kimliği ve önbelleğin açık olup olmadığı
 * sayfadan gelir (`config`); worker bunları meta'da saklar. Bir sayfa önbelleği açmadıkça worker hiçbir şey saklamaz.
 * - config: { build, caching } — her dashboard açılışında; yeni yayın görülünce önbellek sürümü döner.
 * - shell-ready: { userId } — kabuğun sahibi; başka kullanıcıysa öncekinin kabukları silinir, sekmeler ısıtılır.
 * - logout — kabuklar ve paylaşılan fotoğraf silinir.
 */
export const CONFIG_MESSAGE = "lumimate:config";
export const SHELL_READY_MESSAGE = "lumimate:shell-ready";
export const LOGOUT_MESSAGE = "lumimate:logout";

export type WorkerMessage =
  | { type: typeof CONFIG_MESSAGE; build: string; caching: boolean }
  | { type: typeof SHELL_READY_MESSAGE; userId: string }
  | { type: typeof LOGOUT_MESSAGE };

const USER_ID = /^[A-Za-z0-9-]{8,64}$/u;

export function parseWorkerMessage(value: unknown): WorkerMessage | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  if (record.type === LOGOUT_MESSAGE) return { type: LOGOUT_MESSAGE };
  if (record.type === SHELL_READY_MESSAGE && typeof record.userId === "string" && USER_ID.test(record.userId)) {
    return { type: SHELL_READY_MESSAGE, userId: record.userId };
  }
  if (record.type === CONFIG_MESSAGE && typeof record.build === "string" && typeof record.caching === "boolean") {
    return { type: CONFIG_MESSAGE, build: normalizeBuild(record.build), caching: record.caching };
  }
  return null;
}
