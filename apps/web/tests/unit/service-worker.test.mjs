import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { registerRouteHooks } from "./helpers/route-hooks.mjs";

// Service worker'ın saf kuralları ve çekirdeği (lib/sw): hangi istek önbelleğe girer/girmez, gezinmenin ağ-önce ve
// önbellek yedeği, çevrimdışı sayfası, RSC'nin tam sayfa yüklemeye dönmesi, yayın sürümlemesi, kabuğun kullanıcıya
// bağlanması, çıkış, ısıtma ve paylaş menüsü. Tarayıcı yok: Cache Storage bellekte sahtedir, ağ sahte fetch'tir.
registerRouteHooks();

const rules = await import("../../lib/sw/rules.ts");
const share = await import("../../lib/sw/share.ts");
const offlinePage = await import("../../lib/sw/offline-page.ts");
const { createWorkerCore } = await import("../../lib/sw/worker-core.ts");
const { readQuickAdd } = await import("../../lib/quick-entry.ts");

const ORIGIN = "https://app.example";
const USER_A = "aaaaaaaa-0000-4000-8000-000000000001";
const USER_B = "bbbbbbbb-0000-4000-8000-000000000002";

// ---------- Sahte tarayıcı ----------

class FakeCache {
  entries = new Map();
  async match(key, options = {}) {
    const strip = (url) => (options.ignoreSearch ? url.split("?")[0] : url);
    const found = [...this.entries.entries()].find(([url]) => strip(url) === strip(String(key)));
    const entry = found?.[1];
    return entry ? new Response(entry.body.slice(0), { status: entry.status, headers: entry.headers }) : undefined;
  }
  async put(key, response) {
    const body = await response.arrayBuffer();
    this.entries.set(String(key), { body, status: response.status, headers: [...response.headers] });
  }
  async delete(key) {
    return this.entries.delete(String(key));
  }
  async keys() {
    return [...this.entries.keys()].map((url) => ({ url }));
  }
}

class FakeCaches {
  map = new Map();
  async open(name) {
    if (!this.map.has(name)) this.map.set(name, new FakeCache());
    return this.map.get(name);
  }
  async has(name) {
    return this.map.has(name);
  }
  async delete(name) {
    return this.map.delete(name);
  }
  async keys() {
    return [...this.map.keys()];
  }
  urls(name) {
    return [...(this.map.get(name)?.entries.keys() ?? [])].map((url) => url.replace(ORIGIN, ""));
  }
}

function html(body = "<p>kabuk</p>", extra = "") {
  return new Response(
    `<!doctype html><html lang="tr" class="__variable_abc"><head><link rel="stylesheet" href="/_next/static/chunks/app.css">${extra}</head><body>${body}</body></html>`,
    { status: 200, headers: { "content-type": "text/html; charset=utf-8", "content-security-policy": "default-src 'self'", vary: "rsc" } },
  );
}

const opaqueRedirect = () => ({ type: "opaqueredirect", status: 0, redirected: false, headers: new Headers(), clone() { return this; } });

/** Sahte ağ: `routes[path]` → Response | "offline" | işlev. Çağrılar kaydedilir. */
function fakeNetwork(routes = {}) {
  const calls = [];
  let offline = false;
  const fetch = async (request, init) => {
    const url = typeof request === "string" ? request : request.url;
    const path = url.replace(ORIGIN, "");
    calls.push({ path, init, mode: typeof request === "string" ? null : request.mode });
    if (offline) throw new TypeError("Failed to fetch");
    const route = routes[path] ?? routes[path.split("?")[0]];
    const value = typeof route === "function" ? await route(request, init) : route;
    if (value === "offline" || value === undefined) throw new TypeError("Failed to fetch");
    return typeof value?.clone === "function" && value instanceof Response ? value.clone() : value;
  };
  return {
    fetch,
    calls,
    setOffline(next) {
      offline = next;
    },
  };
}

function request(path, { method = "GET", mode = "navigate", headers = {}, referrer = "", form = null } = {}) {
  return {
    url: path.startsWith("http") ? path : `${ORIGIN}${path}`,
    method,
    mode,
    referrer,
    headers: new Headers(headers),
    formData: async () => {
      if (!form) throw new TypeError("not multipart");
      return form;
    },
  };
}

function event(req) {
  const waits = [];
  return {
    request: req,
    waitUntil: (promise) => waits.push(promise),
    // Sonradan eklenen iş de (ör. ağ cevabı gelince başlayan kayıt) beklenir.
    settle: async () => {
      let count;
      do {
        count = waits.length;
        await Promise.all(waits);
      } while (waits.length !== count);
    },
  };
}

const config = (build, caching = true) => ({ type: "lumimate:config", build, caching });

/** Çekirdek + sayfanın yapılandırma mesajı (yayın `build`, önbellek açık). `configured: false` ilk kurulumu taklit eder. */
async function setup({ build = "b2", routes = {}, configured = true, timeout = 30, caches = new FakeCaches(), now } = {}) {
  const net = fakeNetwork(routes);
  let id = 0;
  const core = createWorkerCore({
    origin: ORIGIN,
    caches,
    fetch: net.fetch,
    navigationTimeoutMs: timeout,
    warmDelayMs: 0,
    randomId: () => `share-${String((id += 1)).padStart(4, "0")}`,
    ...(now ? { now } : {}),
  });
  if (configured) await core.handleMessage(config(build));
  return { core, caches, net };
}

async function serve(core, req) {
  const e = event(req);
  const pending = core.handleFetch(e);
  if (pending === null) return null;
  const response = await pending;
  await e.settle();
  return response;
}

// ---------- Kurallar ----------

test("istek sınıfları: kabuk, sayfa, RSC, varlık ve dokunulmayanlar", () => {
  const kind = (path, options) => rules.classifyRequest(request(path, options), ORIGIN);
  assert.equal(kind("/dashboard/today"), "shell");
  assert.equal(kind("/dashboard/nutrition?add=meal&method=camera"), "shell");
  assert.equal(kind("/dashboard/reports"), "page", "eski yönlendirme adresi kabuk değil");
  assert.equal(kind("/login"), "page");
  assert.equal(kind("/"), "page");
  assert.equal(kind("/share", { method: "POST" }), "share-post");
  assert.equal(kind("/share?text=x"), "share-get");
  assert.equal(kind("/share", { mode: "cors" }), "pass");
  assert.equal(kind("/dashboard/plan?_rsc=abc", { mode: "cors", headers: { rsc: "1" } }), "rsc");
  assert.equal(kind("/dashboard/plan", { mode: "cors", headers: { rsc: "1", "next-router-prefetch": "1" } }), "pass");
  assert.equal(kind("/dashboard/plan", { mode: "cors", method: "HEAD", headers: { rsc: "1" } }), "pass", "Next'in bağlantı yoklaması");
  assert.equal(kind("/_next/static/chunks/a1b2.js", { mode: "no-cors" }), "asset");
  assert.equal(kind("/_next/static/media/inter.woff2", { mode: "cors" }), "asset");
  assert.equal(kind("/_next/static/service-worker/sw.js", { mode: "same-origin" }), "pass");
  assert.equal(kind("/assets/offline-signal.webp", { mode: "no-cors" }), "asset", "çevrimdışı sayfasının görseli");
  assert.equal(kind("/assets/launch-logo.webp", { mode: "no-cors" }), "asset", "açılış introsunun logosu");
  assert.equal(kind("/icons/icon-192.png", { mode: "no-cors" }), "pass");
  assert.equal(kind("/icons/badge-96.png", { mode: "no-cors" }), "pass");
  assert.equal(kind("/api/nutrition/parse", { mode: "cors" }), "pass");
  assert.equal(kind("/api/push/action", { method: "POST", mode: "cors" }), "pass");
  assert.equal(kind("/dashboard/today", { method: "POST" }), "pass", "server action");
  assert.equal(kind("https://x.supabase.co/rest/v1/rpc/list", { mode: "cors" }), "pass");
  // Asistanın WhatsApp taslağı bağlantısı başka origin: worker karışmaz, önbelleğe almaz.
  assert.equal(kind("https://wa.me/905321234567?text=Merhaba%20Ahmet"), "pass");
  assert.equal(kind("https://wa.me/?text=Merhaba", { mode: "no-cors" }), "pass");
  assert.equal(kind("/manifest.webmanifest", { mode: "cors" }), "pass");
  assert.equal(kind("/__lumimate/meta", { mode: "cors" }), "pass");
});

test("kabuk anahtarı yoldur; yalnız sorgusuz dashboard adresi saklanır", () => {
  assert.equal(rules.shellKey(new URL(`${ORIGIN}/dashboard/today?add=task#x`)), `${ORIGIN}/dashboard/today`);
  assert.equal(rules.shellKey(new URL(`${ORIGIN}/dashboard/plan/`)), `${ORIGIN}/dashboard/plan`);
  assert.equal(rules.canStoreShell(new URL(`${ORIGIN}/dashboard/today`)), true);
  assert.equal(rules.canStoreShell(new URL(`${ORIGIN}/dashboard/nutrition?view=week`)), false);
  assert.equal(rules.canStoreShell(new URL(`${ORIGIN}/login`)), false);
  assert.equal(rules.isShellPath("/dashboard"), false);
});

test("saklanabilir yanıt: 200, aynı origin, yönlendirmesiz HTML", () => {
  const response = (status, type = "basic", contentType = "text/html; charset=utf-8", redirected = false) => ({
    status,
    type,
    redirected,
    headers: new Headers({ "content-type": contentType }),
  });
  assert.equal(rules.isStorableShellResponse(response(200)), true);
  assert.equal(rules.isStorableShellResponse(response(200, "opaqueredirect")), false);
  assert.equal(rules.isStorableShellResponse(response(200, "basic", "text/html", true)), false);
  assert.equal(rules.isStorableShellResponse(response(307)), false);
  assert.equal(rules.isStorableShellResponse(response(500)), false);
  assert.equal(rules.isStorableShellResponse(response(200, "basic", "text/x-component")), false);
  assert.equal(rules.isStorableShellResponse(response(200, "cors")), false);
  assert.equal(rules.isStorableAssetResponse(response(200, "basic", "application/javascript")), true);
  assert.equal(rules.isStorableAssetResponse(response(404, "basic", "text/html")), false);
});

test("önbellek yedeği: giriş sayfalarından ve başka siteden gelen gezinmede kabuk kullanılmaz", () => {
  assert.equal(rules.allowsCacheFallback("", ORIGIN), true);
  assert.equal(rules.allowsCacheFallback(`${ORIGIN}/dashboard/plan`, ORIGIN), true);
  assert.equal(rules.allowsCacheFallback(`${ORIGIN}/login?next=%2Fdashboard`, ORIGIN), false);
  assert.equal(rules.allowsCacheFallback(`${ORIGIN}/auth/callback?code=1`, ORIGIN), false);
  assert.equal(rules.allowsCacheFallback(`${ORIGIN}/signup`, ORIGIN), false);
  assert.equal(rules.allowsCacheFallback(`${ORIGIN}/loginx`, ORIGIN), true);
  assert.equal(rules.allowsCacheFallback("https://accounts.google.com/", ORIGIN), false);
});

test("HTML'deki statik dosyalar: script, stil, font ve RSC yükündeki parçalar (worker paketi hariç)", () => {
  const page = `<link rel="preload" href="/_next/static/media/inter.p.woff2" as="font"><link rel="stylesheet" href="/_next/static/chunks/a.css">
    <script src="/_next/static/chunks/main-1.js" async></script><script src="/_next/static/chunks/main-1.js"></script>
    <script>self.__next_f.push([1,"2:I[\\"123\\",[\\"static/chunks/page-9.js\\",\\"static/chunks/x.js\\"],\\"default\\"]"])</script>
    <script src="/_next/static/service-worker/sw.js"></script><a href="/_next/static/../secret">x</a>`;
  assert.deepEqual(rules.extractAssetPaths(page), [
    "/_next/static/media/inter.p.woff2",
    "/_next/static/chunks/a.css",
    "/_next/static/chunks/main-1.js",
    "/_next/static/chunks/page-9.js",
    "/_next/static/chunks/x.js",
  ]);
});

test("yayın kimliği ve önbellek adları; tutulmayan yayınların önbellekleri", () => {
  assert.equal(rules.normalizeBuild("abc123def456"), "abc123def456");
  assert.equal(rules.normalizeBuild("a/b c"), "abc");
  assert.equal(rules.normalizeBuild(""), "dev");
  assert.deepEqual(rules.parseCacheName("lumimate-pages-b1"), { kind: "pages", build: "b1" });
  assert.equal(rules.parseCacheName("lumimate-share"), null);
  assert.deepEqual(rules.nextBuildList(["b1", "b2"], "b3"), ["b3", "b1", "b2"]);
  assert.deepEqual(rules.nextBuildList(["b3", "b1"], "b3"), ["b3", "b1"]);
  assert.deepEqual(
    rules.staleCacheNames(["lumimate-pages-b1", "lumimate-assets-b1", "lumimate-pages-b2", "lumimate-share", "lumimate-meta", "other"], new Set(["b2"])),
    ["lumimate-pages-b1", "lumimate-assets-b1"],
  );
});

test("worker mesajları doğrulanır", () => {
  assert.deepEqual(rules.parseWorkerMessage({ type: "lumimate:shell-ready", userId: USER_A }), { type: "lumimate:shell-ready", userId: USER_A });
  assert.equal(rules.parseWorkerMessage({ type: "lumimate:shell-ready", userId: "<x>" }), null);
  assert.deepEqual(rules.parseWorkerMessage({ type: "lumimate:logout" }), { type: "lumimate:logout" });
  assert.equal(rules.parseWorkerMessage("lumimate:logout"), null);
  assert.deepEqual(rules.parseWorkerMessage(config("abc/../1", false)), { type: "lumimate:config", build: "abc..1", caching: false });
  assert.equal(rules.parseWorkerMessage({ type: "lumimate:config", build: "a", caching: "yes" }), null);
});

// ---------- Paylaşım ----------

const image = (size = 3, type = "image/jpeg", name = "tabak.jpg") => new File([new Uint8Array(size)], name, { type });
// 30 MB üstü dosya ayırmadan: FormData benzeri nesne (worker ve ayrıştırma yalnız get/getAll kullanır).
const bigForm = (type) => ({ get: () => null, getAll: (name) => (name === "media" ? [{ size: share.SHARE_MAX_BYTES + 1, type, name: "x" }] : []) });

test("paylaşım ayrıştırma: ilk kullanılabilir görsel, büyük ya da görsel olmayan dosyanın nedeni", () => {
  const form = new FormData();
  form.set("title", "Öğle");
  form.append("media", image(0));
  form.append("media", new File([new Uint8Array(2)], "a.txt", { type: "text/plain" }));
  form.append("media", image(5));
  const parsed = share.parseShareForm(form);
  assert.equal(parsed.image?.size, 5);
  assert.equal(parsed.ignoredFiles, 1);
  assert.equal(parsed.problem, null);
  assert.deepEqual(parsed.fields, { title: "Öğle", text: null, url: null });

  assert.equal(share.parseShareForm(bigForm("image/png")).problem, "too-large");
  const other = new FormData();
  other.append("media", new File([new Uint8Array(1)], "a.pdf", { type: "application/pdf" }));
  assert.equal(share.parseShareForm(other).problem, "unsupported");
  assert.equal(share.parseShareForm(new FormData()).problem, null);

  assert.deepEqual(readQuickAdd(new URL(share.sharedPhotoHref("abcd-1234-ef"), ORIGIN).searchParams), {
    kind: "meal",
    method: "shared",
    shared: { id: "abcd-1234-ef" },
  });
  assert.equal(share.safeFileName("a‮/b\\c.jpg"), "abc.jpg");
  assert.equal(share.safeFileName(""), "paylasilan-fotograf");
});

// ---------- Çevrimdışı sayfası ----------

test("çevrimdışı sayfası: kaçışlı yeniden dene adresi, özetle izinli tek betik, aynı origin stil", async () => {
  const page = offlinePage.renderOfflinePage({
    retryHref: '/dashboard/plan?x="><script>alert(1)</script>',
    homeHref: "/dashboard/today",
    appPage: true,
    stylesheets: ["/_next/static/chunks/a.css", "https://evil.example/x.css", "/_next/static/../x.css"],
    htmlClass: '__variable_1 "><script>',
  });
  assert.match(page, /Çevrimdışısın/);
  assert.match(page, /Bu sayfa bu cihazda henüz açılmadı/);
  assert.match(page, /href="\/dashboard\/plan\?x=&quot;&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt;"/);
  assert.match(page, /Bugün'e dön/);
  assert.equal(page.match(/<script>/g).length, 1, "yalnız kendi betiği");
  assert.match(page, /<link rel="stylesheet" href="\/_next\/static\/chunks\/a.css">/);
  assert.doesNotMatch(page, /evil\.example|\.\.\/x\.css/);
  assert.match(page, /class="__variable_1 script"/);
  assert.match(page, /<img class="art" src="\/assets\/offline-signal\.webp" width="136" height="104" alt="">/);
  assert.equal(offlinePage.safeAppHref("//evil.example/x"), "/dashboard/today");

  const expected = `'sha256-${createHash("sha256").update(offlinePage.OFFLINE_PAGE_SCRIPT, "utf8").digest("base64")}'`;
  assert.equal(await offlinePage.offlineScriptHash(), expected);
  assert.match(await offlinePage.offlinePageCsp(), new RegExp(`script-src ${expected.replace(/[+/]/g, "\\$&")}`));
  assert.match(offlinePage.OFFLINE_PAGE_SCRIPT, /^[\x20-\x7e]+$/, "betik ASCII (özet kodlamadan bağımsız)");
});

// ---------- Çekirdek: gezinme ----------

test("kabuk: çevrimiçi açılış saklanır, çevrimdışı soğuk açılış önbellekten gelir (sorgulu adres dahil)", async () => {
  const { core, caches, net } = await setup({ routes: { "/dashboard/today": html("<p>bugün</p>") } });
  const online = await serve(core, request("/dashboard/today"));
  assert.equal(online.status, 200);
  assert.deepEqual(caches.urls("lumimate-pages-b2"), ["/dashboard/today"]);
  const stored = await (await caches.open("lumimate-pages-b2")).match(`${ORIGIN}/dashboard/today`);
  assert.equal(stored.headers.get("x-lumimate-build"), "b2");
  assert.equal(stored.headers.get("content-security-policy"), "default-src 'self'", "güvenlik başlıkları kabukla kalır");
  assert.equal(stored.headers.get("vary"), null);

  net.setOffline(true);
  const offline = await serve(core, request("/dashboard/today"));
  assert.equal(offline.status, 200);
  assert.match(await offline.text(), /bugün/);
  const shortcut = await serve(core, request("/dashboard/today?add=task"));
  assert.match(await shortcut.text(), /bugün/, "kısayol adresi aynı kabuğu açar");
});

test("kabuk: ağ cevabı kaydı beklemeden akarak döner, kayıt gövde bitince yapılır", async () => {
  let finish;
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode("<p>akış"));
      finish = () => {
        controller.enqueue(encoder.encode("</p>"));
        controller.close();
      };
    },
  });
  const { core, caches } = await setup({
    routes: { "/dashboard/today": () => new Response(body, { headers: { "content-type": "text/html; charset=utf-8" } }) },
  });
  const e = event(request("/dashboard/today"));
  const response = await Promise.race([core.handleFetch(e), new Promise((resolve) => setTimeout(() => resolve("bekledi"), 200))]);
  assert.notEqual(response, "bekledi", "sayfa tam gövdeyi beklemeden cevap alır");
  finish();
  assert.equal(await response.text(), "<p>akış</p>");
  await e.settle();
  assert.deepEqual(caches.urls("lumimate-pages-b2"), ["/dashboard/today"]);
});

test("kabuk: sorgulu adres, yönlendirme (oturum yok) ve 5xx saklanmaz; 5xx'te eldeki kabuk gösterilir", async () => {
  let todayResponse = () => html("<p>v1</p>");
  const { core, caches } = await setup({
    routes: {
      "/dashboard/nutrition": html("<p>gün</p>"),
      "/dashboard/today": () => todayResponse(),
      "/dashboard/plan": () => opaqueRedirect(),
    },
  });
  await serve(core, request("/dashboard/nutrition?view=week"));
  assert.deepEqual(caches.urls("lumimate-pages-b2"), [], "sorgulu adres saklanmaz");

  const redirected = await serve(core, request("/dashboard/plan"));
  assert.equal(redirected.type, "opaqueredirect", "giriş yönlendirmesi olduğu gibi gider");
  assert.deepEqual(caches.urls("lumimate-pages-b2"), []);

  await serve(core, request("/dashboard/today"));
  todayResponse = () => new Response("hata", { status: 503, headers: { "content-type": "text/html" } });
  const fallback = await serve(core, request("/dashboard/today"));
  assert.equal(fallback.status, 200);
  assert.match(await fallback.text(), /v1/);
});

test("kabuk: ağ yavaşsa kısa beklemeden sonra önbellek, ağ cevabı gelince kabuk tazelenir", async () => {
  let release;
  let version = "eski";
  const { core, caches } = await setup({
    timeout: 20,
    routes: {
      "/dashboard/today": () =>
        version === "eski" ? html("<p>eski</p>") : new Promise((resolve) => (release = () => resolve(html("<p>yeni</p>")))),
    },
  });
  await serve(core, request("/dashboard/today"));
  version = "yeni";
  const e = event(request("/dashboard/today"));
  const response = await core.handleFetch(e);
  assert.match(await response.text(), /eski/, "zaman aşımında önbellekteki kabuk");
  release();
  await e.settle();
  assert.match(await (await (await caches.open("lumimate-pages-b2")).match(`${ORIGIN}/dashboard/today`)).text(), /yeni/);
});

test("kabuk yoksa çevrimdışı sayfası (503, kendi CSP'si); varsa Bugün'e dönüş bağlantısı", async () => {
  const { core, net } = await setup({ routes: { "/dashboard/today": html() } });
  net.setOffline(true);
  const first = await serve(core, request("/dashboard/plan?task=1"));
  assert.equal(first.status, 503);
  assert.equal(first.headers.get("x-lumimate-offline"), "1");
  assert.match(first.headers.get("content-security-policy"), /default-src 'none'/);
  const body = await first.text();
  assert.match(body, /Çevrimdışısın/);
  assert.match(body, /href="\/dashboard\/plan\?task=1"/);
  assert.doesNotMatch(body, /Bugün'e dön/);

  net.setOffline(false);
  await serve(core, request("/dashboard/today"));
  net.setOffline(true);
  const second = await (await serve(core, request("/dashboard/plan"))).text();
  assert.match(second, /Bugün'e dön/);
  assert.match(second, /\/_next\/static\/chunks\/app.css/, "uygulamanın yazı tipi için stil");
  assert.match(second, /class="__variable_abc"/);
});

test("giriş sayfası saklanmaz; ağsızken çevrimdışı sayfası; kök adres kabuğa yönlenir", async () => {
  const { core, caches, net } = await setup({ routes: { "/login": html("<p>giriş</p>"), "/dashboard/today": html() } });
  await serve(core, request("/login"));
  assert.deepEqual(caches.urls("lumimate-pages-b2"), []);
  net.setOffline(true);
  const login = await serve(core, request("/login"));
  assert.equal(login.status, 503);
  assert.match(await login.text(), /İnternete bağlanınca sayfa açılır/);
  const root = await serve(core, request("/"));
  assert.equal(root.status, 503, "kabuk yoksa çevrimdışı sayfası");
  net.setOffline(false);
  await serve(core, request("/dashboard/today"));
  net.setOffline(true);
  const rootWithShell = await serve(core, request("/"));
  assert.equal(rootWithShell.status, 302);
  assert.equal(rootWithShell.headers.get("location"), `${ORIGIN}/dashboard/today`);
});

test("girişten ya da başka siteden gelen gezinmede önbellekteki kabuk gösterilmez", async () => {
  const { core, net } = await setup({ routes: { "/dashboard/today": html("<p>A</p>") } });
  await serve(core, request("/dashboard/today"));
  net.setOffline(true);
  const fromLogin = await serve(core, request("/dashboard/today", { referrer: `${ORIGIN}/login` }));
  assert.equal(fromLogin.status, 503);
  const fromGoogle = await serve(core, request("/dashboard/today", { referrer: "https://accounts.google.com/" }));
  assert.equal(fromGoogle.status, 503);
});

test("asistan ve Google Takvim: API istekleri ve OAuth dönüşü worker'dan geçmez; dönüşteki sorgulu Ayarlar adresi saklanmaz", async () => {
  const kind = (path, options) => rules.classifyRequest(request(path, options), ORIGIN);
  // Sohbet (POST, SSE akışı; GET geçmiş), eylem kartı kararları, takvim durumu/bağlantı kesme ve bağlanma başlangıcı.
  assert.equal(kind("/api/ai/chat", { method: "POST", mode: "cors", headers: { accept: "text/event-stream" } }), "pass");
  assert.equal(kind("/api/ai/chat?threadId=t1", { mode: "cors" }), "pass");
  assert.equal(kind("/api/ai/actions/00000000-0000-4000-8000-000000000001", { method: "POST", mode: "cors" }), "pass");
  assert.equal(kind("/api/integrations/google-calendar", { mode: "cors" }), "pass");
  assert.equal(kind("/api/integrations/google-calendar", { method: "DELETE", mode: "cors" }), "pass");
  // Çok hesap: hesap kimlikli kaldırma ve varsayılan hesabı değiştirme.
  const accountQuery = "?accountId=00000000-0000-4000-8000-000000000001";
  assert.equal(kind(`/api/integrations/google-calendar${accountQuery}`, { method: "DELETE", mode: "cors" }), "pass");
  assert.equal(kind("/api/integrations/google-calendar", { method: "PATCH", mode: "cors" }), "pass");
  assert.equal(kind("/api/integrations/google-calendar/connect", { method: "POST", mode: "cors" }), "pass");
  // Google'dan dönüş üst düzey GET gezinmesidir: /api altında olduğu için kabuk ya da sayfa sayılmaz.
  const callback = "/api/integrations/google-calendar/callback?code=c&state=s";
  assert.equal(kind(callback, { referrer: "https://accounts.google.com/" }), "pass");

  const { core, caches, net } = await setup({
    routes: { "/dashboard/settings": html("<p>ayarlar</p>"), "/api/integrations/google-calendar/callback": html() },
  });
  for (const path of ["/api/ai/chat", callback]) {
    const options = path === callback ? { referrer: "https://accounts.google.com/" } : { method: "POST", mode: "cors" };
    assert.equal(core.handleFetch(event(request(path, options))), null, `${path} ağa gider`);
  }
  assert.equal(net.calls.length, 0, "worker bu istekleri kendisi göndermez (tarayıcı doğrudan ağa gider)");

  // Callback'in 303 hedefi (Referrer-Policy: no-referrer) kabuk gezinmesidir: çevrimiçiyken ağ cevabı gelir ve sorgulu
  // adres saklanmaz; sorgusuz Ayarlar kabuğu (ör. ısıtmadan) varsa ağ düşünce o açılır, adresin sorgusu sayfada kalır
  // (`?calendar=` istemcide window.location'dan okunur).
  const back = "/dashboard/settings?tab=ai&calendar=connected";
  assert.equal(kind(back), "shell");
  assert.equal((await serve(core, request(back))).status, 200);
  assert.deepEqual(caches.urls("lumimate-pages-b2"), [], "sorgulu dönüş adresi saklanmaz");
  await serve(core, request("/dashboard/settings"));
  net.setOffline(true);
  assert.match(await (await serve(core, request(back))).text(), /ayarlar/);
  // Google'ın referrer'ı ulaşsaydı (başka site) önbellekteki kabuk kullanılmazdı.
  assert.equal((await serve(core, request(back, { referrer: "https://accounts.google.com/" }))).status, 503);
});

test("RSC: önbelleğe alınmaz; ağsız düşerse tam sayfa yüklemesi için RSC olmayan 503; önceden yükleme karışılmaz", async () => {
  const { core, caches, net } = await setup({
    routes: { "/dashboard/plan": () => new Response("0:{}", { headers: { "content-type": "text/x-component" } }) },
  });
  const rsc = (headers = {}) => request("/dashboard/plan?_rsc=1", { mode: "cors", headers: { rsc: "1", ...headers } });
  const online = await serve(core, rsc());
  assert.equal(online.headers.get("content-type"), "text/x-component");
  assert.deepEqual(await caches.keys(), ["lumimate-meta"], "kabuk ya da varlık önbelleği açılmadı");
  net.setOffline(true);
  const offline = await serve(core, rsc());
  assert.equal(offline.status, 503);
  assert.equal(offline.headers.get("content-type"), "text/plain; charset=utf-8");
  assert.equal(core.handleFetch(event(rsc({ "next-router-prefetch": "1" }))), null);
});

test("statik dosya: ilk istekte saklanır, sonra ağa gitmeden önbellekten; API ve Supabase'e dokunulmaz", async () => {
  const { core, caches, net } = await setup({
    routes: { "/_next/static/chunks/a.js": new Response("js", { headers: { "content-type": "application/javascript" } }) },
  });
  const asset = () => request("/_next/static/chunks/a.js", { mode: "no-cors" });
  assert.equal(await (await serve(core, asset())).text(), "js");
  assert.deepEqual(caches.urls("lumimate-assets-b2"), ["/_next/static/chunks/a.js"]);
  net.setOffline(true);
  assert.equal(await (await serve(core, asset())).text(), "js");
  assert.equal(net.calls.filter((call) => call.path === "/_next/static/chunks/a.js").length, 1);
  assert.equal(await (await serve(core, request("/_next/static/chunks/a.js?dpl=dpl_1", { mode: "no-cors" }))).text(), "js", "sorgu eki yok sayılır");
  assert.equal(core.handleFetch(event(request("/api/ai/usage", { mode: "cors" }))), null);
  assert.equal(core.handleFetch(event(request("https://x.supabase.co/rest/v1/rpc/a", { mode: "cors", method: "POST" }))), null);
});

// ---------- Sürümleme ----------

test("yeni yayın: geçerli ve kabuğu olan bir önceki yayın tutulur, daha eskiler silinir; eski kayıt kullanılınca taşınır", async () => {
  const { core, caches, net } = await setup({ build: "b1" });
  await (await caches.open("lumimate-pages-b1")).put(`${ORIGIN}/dashboard/today`, html("<p>b1</p>"));
  await (await caches.open("lumimate-assets-b1")).put(`${ORIGIN}/_next/static/chunks/old.js`, new Response("eski"));
  await core.handleMessage(config("b2")); // b2 sayfa saklamadan b3 geldi (ör. iki yayın arka arkaya)
  await core.handleMessage(config("b3"));
  assert.deepEqual((await caches.keys()).sort(), ["lumimate-assets-b1", "lumimate-meta", "lumimate-pages-b1"]);

  net.setOffline(true);
  const shell = await serve(core, request("/dashboard/today"));
  assert.match(await shell.text(), /b1/, "eski kabuk açılır");
  const chunk = await serve(core, request("/_next/static/chunks/old.js", { mode: "no-cors" }));
  assert.equal(await chunk.text(), "eski", "eski kabuğun parçası bulunur");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(caches.urls("lumimate-assets-b3"), ["/_next/static/chunks/old.js"]);
  assert.deepEqual(caches.urls("lumimate-pages-b3"), ["/dashboard/today"]);

  // Önbellekten açılan eski kabuğun sayfası (b1) yapılandırmayı geri almaz.
  await core.handleMessage(config("b1"));
  await serve(core, request("/_next/static/chunks/new.js", { mode: "no-cors" })).catch(() => null);
  assert.equal(await caches.has("lumimate-assets-b1"), true);
  assert.equal(await caches.has("lumimate-pages-b3"), true);

  // Bir sonraki yayında b1 silinir; taşınan kayıtlar b3'te kalır.
  await core.handleMessage(config("b4"));
  assert.deepEqual((await caches.keys()).filter((name) => name !== "lumimate-meta").sort(), ["lumimate-assets-b3", "lumimate-pages-b3"]);
});

test("worker yeniden başlayınca yapılandırma meta'dan okunur (mesaj beklemeden önbellekten açılır)", async () => {
  const first = await setup({ routes: { "/dashboard/today": html("<p>kalıcı</p>") } });
  await serve(first.core, request("/dashboard/today"));
  const restarted = await setup({ caches: first.caches, configured: false });
  restarted.net.setOffline(true);
  assert.match(await (await serve(restarted.core, request("/dashboard/today"))).text(), /kalıcı/);
});

// ---------- Kullanıcı, çıkış, ısıtma ----------

function warmRoutes(label) {
  const routes = {};
  for (const path of rules.WARM_PATHS) {
    routes[path] = () => html(`<p>${label} ${path}</p>`, `<script src="/_next/static/chunks/${path.split("/").pop()}.js"></script>`);
  }
  routes["/_next/static/chunks/app.css"] = () => new Response("css");
  for (const path of rules.WARM_PATHS) routes[`/_next/static/chunks/${path.split("/").pop()}.js`] = () => new Response("js");
  return routes;
}

test("kabuk hazır: sekmeler ve parçaları arka planda bir kez önbelleğe alınır", async () => {
  const { core, caches, net } = await setup({ routes: warmRoutes("A") });
  await core.handleMessage({ type: "lumimate:shell-ready", userId: USER_A });
  assert.deepEqual(caches.urls("lumimate-pages-b2").sort(), [...rules.WARM_PATHS].sort());
  assert.equal(caches.urls("lumimate-assets-b2").length, rules.WARM_PATHS.length + 1);
  const stored = await (await caches.open("lumimate-pages-b2")).match(`${ORIGIN}/dashboard/plan`);
  assert.equal(stored.headers.get("x-lumimate-owner"), USER_A);
  const fetched = net.calls.length;
  await core.handleMessage({ type: "lumimate:shell-ready", userId: USER_A });
  assert.equal(net.calls.length, fetched, "aynı yayın ve kullanıcıda yeniden indirilmez");
});

test("çevrimdışı sayfasının görseli ısıtmada önbelleğe alınır, ağsızken önbellekten gelir; dosya saydam 3x WebP", async () => {
  const routes = warmRoutes("A");
  routes[rules.OFFLINE_ART_PATH] = () => new Response("webp", { headers: { "content-type": "image/webp" } });
  const { core, caches, net } = await setup({ routes });
  await core.handleMessage({ type: "lumimate:shell-ready", userId: USER_A });
  assert.ok(caches.urls("lumimate-assets-b2").includes(rules.OFFLINE_ART_PATH));

  net.setOffline(true);
  const page = await serve(core, request("/dashboard/yeni-sayfa"));
  assert.equal(page.status, 503);
  assert.match(await page.text(), new RegExp(`src="${rules.OFFLINE_ART_PATH.replaceAll(".", "\\.")}"`));
  const art = await serve(core, request(rules.OFFLINE_ART_PATH, { mode: "no-cors" }));
  assert.equal(await art.text(), "webp", "sayfanın görseli ağ olmadan önbellekten");

  // Gerçek dosya: WebP (VP8X, alfa bayrağı açık), 136 css px gösterimin 3 katı genişlik.
  const bytes = readFileSync(new URL(`../../public${rules.OFFLINE_ART_PATH}`, import.meta.url));
  assert.equal(`${bytes.subarray(0, 4)}${bytes.subarray(8, 16)}`, "RIFFWEBPVP8X");
  assert.ok(bytes[20] & 0x10, "alfa kanalı var");
  assert.equal(1 + bytes.readUIntLE(24, 3), 408);
  assert.ok(bytes.length < 24 * 1024, "ön önbelleğe giren dosya küçük kalır");
});

test("açılış introsunun logosu ısıtmada önbelleğe alınır, ağsızken önbellekten gelir; dosya saydam, küçük WebP", async () => {
  const routes = warmRoutes("A");
  routes[rules.LAUNCH_LOGO_PATH] = () => new Response("logo", { headers: { "content-type": "image/webp" } });
  const { core, caches, net } = await setup({ routes });
  await core.handleMessage({ type: "lumimate:shell-ready", userId: USER_A });
  assert.ok(caches.urls("lumimate-assets-b2").includes(rules.LAUNCH_LOGO_PATH));

  net.setOffline(true);
  // Logo hem arka plan görseli (no-cors) hem maske (cors) olarak istenir.
  for (const mode of ["no-cors", "cors"]) {
    const logo = await serve(core, request(rules.LAUNCH_LOGO_PATH, { mode }));
    assert.equal(await logo.text(), "logo", `ağ olmadan önbellekten (${mode})`);
  }

  // Gerçek dosya: WebP (VP8X, alfa bayrağı açık), kare tuval (scripts/generate-pwa-icons.mjs).
  const bytes = readFileSync(new URL(`../../public${rules.LAUNCH_LOGO_PATH}`, import.meta.url));
  assert.equal(`${bytes.subarray(0, 4)}${bytes.subarray(8, 16)}`, "RIFFWEBPVP8X");
  assert.ok(bytes[20] & 0x10, "alfa kanalı var");
  assert.equal(1 + bytes.readUIntLE(24, 3), 1 + bytes.readUIntLE(27, 3), "kare");
  assert.ok(bytes.length < 48 * 1024, "ön önbelleğe giren ve soğuk açılışta beklenen dosya küçük kalır");
});

test("ısıtma oturum yoksa (yönlendirme) ya da ağ düşerse durur, kabuk saklamaz", async () => {
  const { core, caches } = await setup({ routes: { "/dashboard/today": () => opaqueRedirect() } });
  await core.handleMessage({ type: "lumimate:shell-ready", userId: USER_A });
  assert.deepEqual(caches.urls("lumimate-pages-b2"), []);
});

test("başka kullanıcı kabuğu bildirince öncekinin kabukları ve paylaşılan fotoğrafı silinir", async () => {
  const { core, caches, net } = await setup({ routes: warmRoutes("A") });
  await core.handleMessage({ type: "lumimate:shell-ready", userId: USER_A });
  await (await caches.open("lumimate-share")).put(`${ORIGIN}/__lumimate/share/x`, new Response("foto"));
  net.setOffline(true);
  await core.handleMessage({ type: "lumimate:shell-ready", userId: USER_B });
  assert.deepEqual(caches.urls("lumimate-pages-b2"), []);
  assert.equal(await caches.has("lumimate-share"), false);
  assert.equal(caches.urls("lumimate-assets-b2").length > 0, true, "statik dosyalar kişisel değil, kalır");
  const offline = await serve(core, request("/dashboard/plan"));
  assert.equal(offline.status, 503, "B için A'nın kabuğu gösterilmez");
});

test("sahibi farklı kabuk gösterilmez (ikinci kilit)", async () => {
  const { core, caches, net } = await setup({ routes: warmRoutes("A") });
  await core.handleMessage({ type: "lumimate:shell-ready", userId: USER_A });
  const page = await (await caches.open("lumimate-pages-b2")).match(`${ORIGIN}/dashboard/plan`);
  const headers = new Headers(page.headers);
  headers.set("x-lumimate-owner", USER_B);
  await (await caches.open("lumimate-pages-b2")).put(`${ORIGIN}/dashboard/plan`, new Response(await page.text(), { headers }));
  net.setOffline(true);
  assert.equal((await serve(core, request("/dashboard/plan"))).status, 503);
});

test("çıkış: kabuklar ve paylaşılan fotoğraf silinir, sonraki kabuk sahipsiz başlar", async () => {
  const { core, caches, net } = await setup({ routes: warmRoutes("A") });
  await core.handleMessage({ type: "lumimate:shell-ready", userId: USER_A });
  await (await caches.open("lumimate-share")).put(`${ORIGIN}/__lumimate/share/x`, new Response("foto"));
  await core.handleMessage({ type: "lumimate:logout" });
  assert.deepEqual((await caches.keys()).sort(), ["lumimate-assets-b2", "lumimate-meta"]);
  net.setOffline(true);
  assert.equal((await serve(core, request("/dashboard/today"))).status, 503);
});

// ---------- Paylaş menüsü ----------

test("paylaşılan fotoğraf cihazda saklanır ve Beslenme öğün analizine yönlenir; yalnız sonuncusu tutulur", async () => {
  const { core, caches, net } = await setup();
  net.setOffline(true); // ağ gerekmez
  const post = (form) => serve(core, request("/share", { method: "POST", form }));
  const form = new FormData();
  form.set("text", "öğle yemeği");
  form.append("media", image(4, "image/jpeg", "IMG_1.jpg"));
  const first = await post(form);
  assert.equal(first.status, 303);
  const location = new URL(first.headers.get("location"));
  assert.equal(location.origin, ORIGIN);
  assert.deepEqual(readQuickAdd(location.searchParams), { kind: "meal", method: "shared", shared: { id: "share-0001" } });
  const stored = await (await caches.open("lumimate-share")).match(`${ORIGIN}/__lumimate/share/share-0001`);
  assert.equal(stored.headers.get("content-type"), "image/jpeg");
  assert.equal(decodeURIComponent(stored.headers.get("x-lumimate-name")), "IMG_1.jpg");
  assert.equal((await stored.arrayBuffer()).byteLength, 4);

  const second = new FormData();
  second.append("media", image(2, "image/png", "b.png"));
  await post(second);
  assert.deepEqual(caches.urls("lumimate-share"), ["/__lumimate/share/share-0002"]);
});

test("paylaşılan metin görev paneline; büyük dosya ve bozuk gövde nedeniyle Beslenme'ye; GET de çözülür", async () => {
  const { core } = await setup();
  const post = async (form) => new URL((await serve(core, request("/share", { method: "POST", form }))).headers.get("location"));
  const text = new FormData();
  text.set("title", "Ekmek tarifi");
  text.set("text", "https://example.com/ekmek");
  assert.deepEqual(readQuickAdd((await post(text)).searchParams), { kind: "task", title: "Ekmek tarifi https://example.com/ekmek" });

  const bigTarget = await post(bigForm("image/jpeg"));
  assert.equal(bigTarget.pathname, "/dashboard/nutrition");
  assert.deepEqual(readQuickAdd(bigTarget.searchParams).shared, { problem: "too-large" });

  const broken = await serve(core, request("/share", { method: "POST" }));
  assert.deepEqual(readQuickAdd(new URL(broken.headers.get("location")).searchParams).shared, { problem: "failed" });

  const get = await serve(core, request("/share?title=Not&text=yarın+ara"));
  assert.equal(get.status, 303);
  assert.deepEqual(readQuickAdd(new URL(get.headers.get("location")).searchParams), { kind: "task", title: "Not: yarın ara" });
});

test("24 saatten eski paylaşılan fotoğraf etkinleşmede atılır", async () => {
  let clock = 1_000_000;
  const { core, caches } = await setup({ now: () => clock });
  const form = new FormData();
  form.append("media", image());
  await serve(core, request("/share", { method: "POST", form }));
  assert.equal(caches.urls("lumimate-share").length, 1);
  clock += share.SHARE_TTL_MS + 1;
  await core.activate();
  assert.deepEqual(caches.urls("lumimate-share"), []);
});

// ---------- Yapılandırılmamış worker ve kapatma yolları ----------

test("yapılandırılmamış worker (ilk kurulum) hiçbir şey saklamaz, istekleri ağa bırakır; paylaşım sunucuya gider", async () => {
  const { core, caches, net } = await setup({
    configured: false,
    routes: { "/dashboard/today": html(), "/_next/static/chunks/a.js": new Response("js"), "/share": new Response("sunucu") },
  });
  assert.equal((await serve(core, request("/dashboard/today"))).status, 200);
  assert.equal(await (await serve(core, request("/_next/static/chunks/a.js", { mode: "no-cors" }))).text(), "js");
  assert.equal(await (await serve(core, request("/share", { method: "POST" }))).text(), "sunucu");
  assert.deepEqual(await caches.keys(), []);
  net.setOffline(true);
  await assert.rejects(serve(core, request("/dashboard/today")), "önbellek yok: tarayıcının kendi davranışı");
});

test("önbellek kapatılınca (OFFLINE_DISABLED ya da geliştirme) bütün önbellekler silinir, istekler ağa gider", async () => {
  const { core, caches, net } = await setup({ routes: { "/dashboard/today": html() } });
  await serve(core, request("/dashboard/today"));
  await (await caches.open("lumimate-share")).put(`${ORIGIN}/__lumimate/share/x`, new Response("x"));
  await core.handleMessage(config("b2", false));
  assert.deepEqual(await caches.keys(), ["lumimate-meta"]);
  await serve(core, request("/dashboard/today"));
  assert.deepEqual(await caches.keys(), ["lumimate-meta"], "kapalıyken saklanmaz");
  await core.handleMessage({ type: "lumimate:shell-ready", userId: USER_A });
  assert.equal(net.calls.filter((call) => call.path === "/dashboard/plan").length, 0, "ısıtma yok");
  // Yeniden açılınca baştan başlar.
  await core.handleMessage(config("b2"));
  await serve(core, request("/dashboard/today"));
  assert.deepEqual(caches.urls("lumimate-pages-b2"), ["/dashboard/today"]);
});

test("tam kapatma yolu: bütün uygulama önbellekleri silinir", async () => {
  const { core, caches } = await setup({ routes: { "/dashboard/today": html() } });
  await serve(core, request("/dashboard/today"));
  await core.deleteAllAppCaches();
  assert.deepEqual(await caches.keys(), []);
});
