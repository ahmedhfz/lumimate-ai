import {
  allowsCacheFallback,
  assetsCacheName,
  canStoreShell,
  classifyRequest,
  CONFIG_MESSAGE,
  extractAssetPaths,
  isAppCache,
  isStorableAssetResponse,
  isStorableShellResponse,
  KEPT_BUILDS,
  KEPT_SHELL_HEADERS,
  LOGOUT_MESSAGE,
  META_CACHE,
  META_PATH,
  NAVIGATION_TIMEOUT_MS,
  nextBuildList,
  pagesCacheName,
  parseCacheName,
  parseWorkerMessage,
  PRECACHE_PATHS,
  SHARE_CACHE,
  shellKey,
  SHELL_READY_MESSAGE,
  staleCacheNames,
  START_PATH,
  WARM_PATHS,
  type RequestInfoLike,
  type RequestKind,
} from "./rules";
import { offlinePageCsp, renderOfflinePage, shellLookFromHtml } from "./offline-page";
import {
  parseShareForm,
  safeFileName,
  shareEntryPath,
  sharedPhotoHref,
  sharedTextHref,
  shareProblemHref,
  SHARE_TTL_MS,
  type ShareFormLike,
} from "./share";
import { sharedTaskTitle } from "../share-target";
import { taskEntryHref } from "../quick-entry";

// Service worker'ın önbellek, çevrimdışı açılış ve paylaşım çekirdeği. `self`e dokunmaz: tarayıcı API'leri (Cache
// Storage, fetch) bağımlılık olarak verilir; worker girişi (lib/sw/service-worker.ts) olayları buraya bağlar, birim
// testleri sahte önbellekle çalıştırır.
//
// Yapılandırma sayfadan gelir (lumimate:config): Next'in worker derlemesi env gömmediği için yayın kimliği ve önbelleğin
// açık olup olmadığı worker'a mesajla bildirilir ve meta'da saklanır. Bir production sayfası önbelleği açmadıkça worker
// hiçbir şey saklamaz, istekleri olduğu gibi ağa bırakır (ilk kurulum, geliştirme, OFFLINE_DISABLED).
//
// Önbellekler (ad yayın kimliğiyle sürümlüdür):
// - lumimate-pages-<yayın>: dashboard kabukları (HTML). Kullanıcıya bağlıdır: sahibi meta'dadır; başka kullanıcı
//   kabuğu bildirince ve çıkışta hepsi silinir.
// - lumimate-assets-<yayın>: içerik hash'li statik dosyalar ve çevrimdışı sayfasının ikonu.
// - lumimate-share: paylaşılan fotoğraf (sayfa alınca siler; 24 saatten eskisi atılır).
// - lumimate-meta: yayın geçmişi, geçerli yayın, önbellek açık mı, kabuk sahibi, ısıtma kaydı.
// Yeni yayın görülünce geçerli yayın ve kabuğu olan bir önceki yayın tutulur, daha eskiler silinir: eski kabuk eski
// parçalarıyla açılabilir. Önceki yayındaki kayıt kullanılınca geçerli önbelleğe kopyalanır. Daha önce görülmüş eski bir
// yayının sayfası (önbellekten açılan eski kabuk) yapılandırmayı geri almaz.

export type CacheLike = {
  match(request: string, options?: { ignoreSearch?: boolean; ignoreVary?: boolean }): Promise<Response | undefined>;
  put(request: string, response: Response): Promise<void>;
  delete(request: string): Promise<boolean>;
  keys(): Promise<readonly { url: string }[]>;
};

export type CacheStorageLike = {
  open(name: string): Promise<CacheLike>;
  has(name: string): Promise<boolean>;
  delete(name: string): Promise<boolean>;
  keys(): Promise<string[]>;
};

export type WorkerRequest = RequestInfoLike & {
  referrer: string;
  formData(): Promise<unknown>;
};

export type WorkerFetchEvent = {
  request: WorkerRequest;
  /** Gezinme ön yüklemesi açıksa tarayıcının başlattığı istek. */
  preloadResponse?: Promise<Response | undefined>;
  waitUntil(promise: Promise<unknown>): void;
};

export type WorkerDeps = {
  origin: string;
  caches: CacheStorageLike;
  fetch: (request: WorkerRequest | string, init?: RequestInit) => Promise<Response>;
  now?: () => number;
  randomId?: () => string;
  navigationTimeoutMs?: number;
  /** Isıtmaya başlamadan önce beklenen süre (sayfanın kendi yüklemesiyle yarışmasın). */
  warmDelayMs?: number;
  log?: (event: string) => void;
};

type Meta = {
  v: 1;
  /** Geçerli yayın (önbellek adları); sayfa bildirene kadar null. */
  build: string | null;
  /** Önbellek açık mı (sayfa bildirir); kapalıyken worker yalnız ağa bırakır. */
  caching: boolean;
  /** Görülen yayınlar, yeniden eskiye (en çok 8): eski sayfanın yapılandırması geri dönüş sayılmasın. */
  history: string[];
  owner: string | null;
  warmed: { build: string; owner: string } | null;
};

type ActiveMeta = Meta & { build: string };

const EMPTY_META: Meta = { v: 1, build: null, caching: false, history: [], owner: null, warmed: null };
const ASSET_CONCURRENCY = 4;

function readMetaValue(value: unknown): Meta {
  if (typeof value !== "object" || value === null) return { ...EMPTY_META };
  const record = value as Record<string, unknown>;
  const strings = (input: unknown) => (Array.isArray(input) ? input.filter((item): item is string => typeof item === "string") : []);
  const warmedRecord = record.warmed as Record<string, unknown> | null | undefined;
  return {
    v: 1,
    build: typeof record.build === "string" ? record.build : null,
    caching: record.caching === true,
    history: strings(record.history),
    owner: typeof record.owner === "string" ? record.owner : null,
    warmed:
      warmedRecord && typeof warmedRecord.build === "string" && typeof warmedRecord.owner === "string"
        ? { build: warmedRecord.build, owner: warmedRecord.owner }
        : null,
  };
}

function isActive(meta: Meta): meta is ActiveMeta {
  return meta.caching && meta.build !== null;
}

export function createWorkerCore(deps: WorkerDeps) {
  const { origin, caches } = deps;
  const now = deps.now ?? (() => Date.now());
  const randomId = deps.randomId ?? (() => crypto.randomUUID());
  const timeoutMs = deps.navigationTimeoutMs ?? NAVIGATION_TIMEOUT_MS;
  const warmDelayMs = deps.warmDelayMs ?? 2500;
  const log = deps.log ?? (() => undefined);
  const metaKey = `${origin}${META_PATH}`;

  // Çıkış, kullanıcı değişimi ve önbelleğin kapanması kuşağı artırır; başlamış bir kayıt ya da ısıtma eski kuşaktaysa
  // yazmaz.
  let generation = 0;
  // Meta oku-yaz zinciri (olaylar await noktalarında iç içe geçebilir). Meta'yı yalnız bu worker yazar; bellekte tutulur
  // (worker yeniden başlayınca önbellekten okunur).
  let metaChain: Promise<unknown> = Promise.resolve();
  let metaMemo: Meta | null = null;
  let warming: Promise<void> | null = null;

  async function readMeta(): Promise<Meta> {
    if (metaMemo) return metaMemo;
    try {
      // Okuma önbellek oluşturmasın (yapılandırılmamış worker iz bırakmaz).
      const response = (await caches.has(META_CACHE)) ? await (await caches.open(META_CACHE)).match(metaKey) : undefined;
      metaMemo = response ? readMetaValue(await response.json()) : { ...EMPTY_META };
    } catch {
      return { ...EMPTY_META };
    }
    return metaMemo;
  }

  function updateMeta(update: (meta: Meta) => Meta | Promise<Meta>): Promise<Meta> {
    const run = metaChain.then(async () => {
      const current = await readMeta();
      const next = await update(current);
      if (next === current) return current;
      metaMemo = next;
      await (await caches.open(META_CACHE)).put(
        metaKey,
        new Response(JSON.stringify(next), { headers: { "content-type": "application/json" } }),
      );
      return next;
    });
    metaChain = run.catch(() => undefined);
    return run;
  }

  async function appCacheNames(): Promise<string[]> {
    try {
      return (await caches.keys()).filter(isAppCache);
    } catch {
      return [];
    }
  }

  async function hasEntries(name: string): Promise<boolean> {
    return (await caches.has(name)) && (await (await caches.open(name)).keys()).length > 0;
  }

  /** Kayıt geçerli önbellekte yoksa eskisinden bulup geçerliye kopyalar (eski yayın silinince kaybolmasın). */
  async function lookup(meta: ActiveMeta, kind: "pages" | "assets", key: string): Promise<Response | null> {
    const current = kind === "pages" ? pagesCacheName(meta.build) : assetsCacheName(meta.build);
    // Statik dosyalar içerik hash'lidir: sorgu (ör. Vercel'in `?dpl=` eki) içeriği değiştirmez, eşleşmede yok sayılır.
    const options = { ignoreVary: true, ignoreSearch: kind === "assets" };
    if (await caches.has(current)) {
      const hit = await (await caches.open(current)).match(key, options);
      if (hit) return hit;
    }
    const others = (await appCacheNames()).filter((name) => name !== current && parseCacheName(name)?.kind === kind);
    const rank = (name: string) => {
      const index = meta.history.indexOf(parseCacheName(name)?.build ?? "");
      return index === -1 ? meta.history.length : index;
    };
    for (const name of others.sort((a, b) => rank(a) - rank(b))) {
      const hit = await (await caches.open(name)).match(key, options);
      if (!hit) continue;
      const copy = hit.clone();
      const gen = generation;
      void caches
        .open(current)
        .then((cache) => (gen === generation ? cache.put(key, copy) : undefined))
        .catch(() => undefined);
      return hit;
    }
    return null;
  }

  async function findShell(meta: ActiveMeta, key: string): Promise<Response | null> {
    const hit = await lookup(meta, "pages", key);
    if (!hit) return null;
    // Sahibi bilinen kabuk başka kullanıcınınsa gösterilmez (sahip değişince zaten silinir; ikinci kilit).
    const owner = hit.headers.get("x-lumimate-owner");
    if (owner && meta.owner && owner !== meta.owner) return null;
    return hit;
  }

  async function storeShell(meta: ActiveMeta, key: string, response: Response, gen: number): Promise<void> {
    try {
      const body = await response.blob();
      const headers = new Headers();
      for (const name of KEPT_SHELL_HEADERS) {
        const value = response.headers.get(name);
        if (value) headers.set(name, value);
      }
      const owner = (await readMeta()).owner;
      headers.set("x-lumimate-build", meta.build);
      headers.set("x-lumimate-stored-at", String(now()));
      if (owner) headers.set("x-lumimate-owner", owner);
      const cache = await caches.open(pagesCacheName(meta.build));
      if (gen !== generation) return;
      await cache.put(key, new Response(body, { status: 200, headers }));
    } catch {
      // Saklanamadı (kota, bozuk gövde): bir sonraki açılışta yeniden denenir.
    }
  }

  async function storeAsset(meta: ActiveMeta, key: string, response: Response, gen: number): Promise<void> {
    try {
      const cache = await caches.open(assetsCacheName(meta.build));
      if (gen !== generation) return;
      await cache.put(key, response);
    } catch {
      // Kota ya da gövde hatası: dosya ağdan gelmeye devam eder.
    }
  }

  async function offlineResponse(meta: Meta, url: URL, appPage: boolean): Promise<Response> {
    let look: { stylesheets: string[]; htmlClass: string } = { stylesheets: [], htmlClass: "" };
    let homeHref: string | null = null;
    try {
      const start = isActive(meta) ? await findShell(meta, `${origin}${START_PATH}`) : null;
      if (start) {
        look = shellLookFromHtml(await start.text());
        if (url.pathname !== START_PATH) homeHref = START_PATH;
      }
    } catch {
      // Görünüm bilgisi okunamadı: sistem yazı tipiyle açılır.
    }
    const html = renderOfflinePage({ retryHref: `${url.pathname}${url.search}`, homeHref, appPage, ...look });
    return new Response(html, {
      status: 503,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "content-security-policy": await offlinePageCsp(),
        "x-content-type-options": "nosniff",
        "referrer-policy": "strict-origin-when-cross-origin",
        "x-lumimate-offline": "1",
      },
    });
  }

  function redirect(path: string): Response {
    return Response.redirect(`${origin}${path}`, 303);
  }

  async function networkFor(event: WorkerFetchEvent): Promise<Response> {
    const preloaded = event.preloadResponse ? await event.preloadResponse.catch(() => undefined) : undefined;
    return preloaded ?? deps.fetch(event.request);
  }

  // ---------- Gezinme ----------

  async function handleShell(meta: ActiveMeta, event: WorkerFetchEvent): Promise<Response> {
    const url = new URL(event.request.url);
    const key = shellKey(url);
    const gen = generation;
    // Kayıt arka planda yapılır: cevap sayfaya beklemeden (akarak) gider.
    const network = networkFor(event).then((response) => {
      if (canStoreShell(url) && isStorableShellResponse(response)) event.waitUntil(storeShell(meta, key, response.clone(), gen));
      return response;
    });
    // Önbellekten cevap verilse de ağ cevabı gelince kabuk tazelenir.
    event.waitUntil(network.catch(() => undefined));

    if (!allowsCacheFallback(event.request.referrer, origin)) {
      return network.catch(() => offlineResponse(meta, url, true));
    }

    let cached: Response | null = null;
    try {
      cached = await findShell(meta, key);
    } catch {
      cached = null;
    }
    if (!cached) return network.catch(() => offlineResponse(meta, url, true));

    const fallback = cached;
    return new Promise<Response>((resolve) => {
      let settled = false;
      const finish = (response: Response, source: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        log(source);
        resolve(response);
      };
      const timer = setTimeout(() => finish(fallback, "shell:timeout"), timeoutMs);
      network.then(
        // Sunucu hatasında (5xx) eldeki kabuk daha iyidir; yönlendirme (oturum yok) olduğu gibi gider.
        (response) => finish(response.status >= 500 ? fallback : response, response.status >= 500 ? "shell:5xx" : "shell:network"),
        () => finish(fallback, "shell:offline"),
      );
    });
  }

  async function handlePage(meta: ActiveMeta, event: WorkerFetchEvent): Promise<Response> {
    const url = new URL(event.request.url);
    try {
      return await networkFor(event);
    } catch {
      // Kök adres ağsızken Bugün'ün kabuğuna gider (oturum kararı sunucuda verilemez; kabuk zaten bu cihazda).
      if (url.pathname === "/" && allowsCacheFallback(event.request.referrer, origin)) {
        const start = await findShell(meta, `${origin}${START_PATH}`).catch(() => null);
        if (start) return Response.redirect(`${origin}${START_PATH}${url.search}`, 302);
      }
      return offlineResponse(meta, url, false);
    }
  }

  /**
   * Next istemci gezinmesi (RSC). Önbelleğe alınmaz. Ağsız düşerse RSC olmayan bir 503 döner: Next bunu "tam sayfa
   * yükle" sayar, gezinme belge isteği olarak bu worker'a gelir ve kabuk (ya da çevrimdışı sayfası) açılır. Böylece
   * soğuk çevrimdışı açılışta sekmeler arasında gezinilebilir.
   */
  async function handleRsc(event: WorkerFetchEvent): Promise<Response> {
    try {
      return await deps.fetch(event.request);
    } catch {
      return new Response("", {
        status: 503,
        headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-lumimate-offline": "1" },
      });
    }
  }

  async function handleAsset(meta: ActiveMeta, event: WorkerFetchEvent): Promise<Response> {
    const key = event.request.url;
    try {
      const hit = await lookup(meta, "assets", key);
      if (hit) return hit;
    } catch {
      // Önbellek okunamadı: ağa düş.
    }
    const response = await deps.fetch(event.request);
    if (isStorableAssetResponse(response)) event.waitUntil(storeAsset(meta, key, response.clone(), generation));
    return response;
  }

  // ---------- Paylaşım ----------

  async function handleSharePost(event: WorkerFetchEvent): Promise<Response> {
    let form: ShareFormLike;
    try {
      form = (await event.request.formData()) as ShareFormLike;
    } catch {
      return redirect(shareProblemHref("failed"));
    }
    const parsed = parseShareForm<Blob & { name?: string }>(form);
    if (parsed.image) {
      const id = randomId();
      try {
        await storeSharedImage(id, parsed.image);
        log("share:image");
        return redirect(sharedPhotoHref(id));
      } catch {
        return redirect(shareProblemHref("failed"));
      }
    }
    if (parsed.problem) return redirect(shareProblemHref(parsed.problem));
    return redirect(sharedTextHref(parsed.fields));
  }

  function handleShareGet(event: WorkerFetchEvent): Response {
    // Gezinme ön yüklemesi kullanılmıyor; sonuçlanmasını beklemek tarayıcı uyarısını önler.
    if (event.preloadResponse) event.waitUntil(event.preloadResponse.catch(() => undefined));
    const params = new URL(event.request.url).searchParams;
    return redirect(taskEntryHref(sharedTaskTitle({ title: params.get("title"), text: params.get("text"), url: params.get("url") })));
  }

  /** Paylaşılan fotoğraf: yalnız en sonuncusu tutulur. */
  async function storeSharedImage(id: string, image: Blob & { name?: string }): Promise<void> {
    const cache = await caches.open(SHARE_CACHE);
    for (const request of await cache.keys()) await cache.delete(request.url);
    await cache.put(
      `${origin}${shareEntryPath(id)}`,
      new Response(image, {
        headers: {
          "content-type": image.type || "application/octet-stream",
          "x-lumimate-name": encodeURIComponent(safeFileName(image.name)),
          "x-lumimate-at": String(now()),
        },
      }),
    );
  }

  async function pruneShared(): Promise<void> {
    if (!(await caches.has(SHARE_CACHE))) return;
    const cache = await caches.open(SHARE_CACHE);
    for (const request of await cache.keys()) {
      const response = await cache.match(request.url);
      const at = Number(response?.headers.get("x-lumimate-at"));
      if (!Number.isFinite(at) || now() - at > SHARE_TTL_MS) await cache.delete(request.url);
    }
  }

  // ---------- Yapılandırma, kullanıcı, çıkış ----------

  async function deleteCaches(filter: (name: string) => boolean): Promise<void> {
    const names = (await appCacheNames()).filter(filter);
    await Promise.all(names.map((name) => caches.delete(name).catch(() => false)));
  }

  /** Bütün uygulama önbellekleri (meta dahil). */
  async function deleteAllAppCaches(): Promise<void> {
    generation += 1;
    metaMemo = null;
    await deleteCaches(() => true);
  }

  async function configure(build: string, caching: boolean): Promise<void> {
    await updateMeta(async (meta) => {
      if (!caching) {
        if (!meta.caching && meta.build === null) return meta;
        // Önbellek kapatıldı (OFFLINE_DISABLED ya da geliştirme): bütün kabuk, varlık ve paylaşım önbellekleri silinir.
        generation += 1;
        await deleteCaches((name) => name !== META_CACHE);
        log("config:disabled");
        return { ...EMPTY_META, owner: meta.owner };
      }
      if (meta.build === build) return meta.caching ? meta : { ...meta, caching: true };
      // Önbellekten açılan eski bir kabuğun sayfası: geçerli yayın geri alınmaz.
      if (meta.caching && meta.history.includes(build)) return meta;
      const history = nextBuildList(meta.history, build);
      const keep = new Set([build]);
      for (const candidate of history.slice(1)) {
        if (keep.size >= KEPT_BUILDS) break;
        if (await hasEntries(pagesCacheName(candidate))) keep.add(candidate);
      }
      const stale = staleCacheNames(await appCacheNames(), keep);
      await Promise.all(stale.map((name) => caches.delete(name).catch(() => false)));
      log(`config:build:${build}:deleted:${stale.length}`);
      return { ...meta, build, caching: true, history };
    });
  }

  async function deletePages(): Promise<void> {
    await deleteCaches((name) => parseCacheName(name)?.kind === "pages" || name === SHARE_CACHE);
  }

  /** Çıkış: bu cihazdaki bütün kabuklar ve paylaşılan fotoğraf silinir; statik dosyalar kişisel değildir, kalır. */
  async function forgetUser(): Promise<void> {
    generation += 1;
    await deletePages();
    await updateMeta((meta) => ({ ...meta, owner: null, warmed: null })).catch(() => undefined);
    log("logout");
  }

  async function shellReady(userId: string): Promise<void> {
    // Süresi geçmiş paylaşılan fotoğraf her açılışta atılır (worker nadiren yeniden etkinleşir).
    await pruneShared().catch(() => undefined);
    const meta = await updateMeta(async (current) => {
      if (current.owner && current.owner !== userId) {
        // Başka kullanıcı: önceki kullanıcının kabukları ve paylaşılan fotoğrafı silinir.
        generation += 1;
        await deletePages();
        log("owner:changed");
        return { ...current, owner: userId, warmed: null };
      }
      return current.owner === userId ? current : { ...current, owner: userId };
    });
    if (!isActive(meta) || (meta.warmed?.build === meta.build && meta.warmed.owner === userId)) return;
    warming ??= warm(meta, userId, generation).finally(() => {
      warming = null;
    });
    await warming;
  }

  async function ensureAsset(meta: ActiveMeta, path: string, gen: number): Promise<void> {
    const key = `${origin}${path}`;
    if (await lookup(meta, "assets", key).catch(() => null)) return;
    if (gen !== generation) return;
    const response = await deps.fetch(key, { credentials: "same-origin" });
    if (isStorableAssetResponse(response)) await storeAsset(meta, key, response, gen);
  }

  /**
   * Dashboard sekmelerinin kabuklarını ve sayfaların gerektirdiği statik dosyaları arka planda önbelleğe alır (yayın ve
   * kullanıcı başına bir kez). Oturum yoksa (yönlendirme), ağ düşerse ya da yayın/kullanıcı değişirse durur.
   */
  async function warm(meta: ActiveMeta, userId: string, gen: number): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, warmDelayMs));
    const stillCurrent = async () => gen === generation && (await readMeta()).build === meta.build;
    const pages = await caches.open(pagesCacheName(meta.build));
    const assets = new Set<string>(PRECACHE_PATHS);
    for (const path of WARM_PATHS) {
      if (!(await stillCurrent())) return;
      const key = `${origin}${path}`;
      const existing = await pages.match(key);
      let html: string;
      if (existing && existing.headers.get("x-lumimate-build") === meta.build) {
        html = await existing.text();
      } else {
        let response: Response;
        try {
          response = await deps.fetch(key, { credentials: "same-origin", redirect: "manual", cache: "no-store" });
        } catch {
          log("warm:offline");
          return;
        }
        if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) {
          log("warm:signed-out");
          return;
        }
        if (!isStorableShellResponse(response)) continue;
        html = await response.clone().text();
        await storeShell(meta, key, response, gen);
      }
      extractAssetPaths(html).forEach((asset) => assets.add(asset));
    }
    const list = [...assets];
    for (let index = 0; index < list.length; index += ASSET_CONCURRENCY) {
      if (!(await stillCurrent())) return;
      await Promise.all(list.slice(index, index + ASSET_CONCURRENCY).map((asset) => ensureAsset(meta, asset, gen).catch(() => undefined)));
    }
    if (!(await stillCurrent())) return;
    await updateMeta((current) =>
      current.owner === userId && current.build === meta.build ? { ...current, warmed: { build: meta.build, owner: userId } } : current,
    ).catch(() => undefined);
    log("warm:done");
  }

  // ---------- Fetch ----------

  /** Önbellek kapalıyken (yapılandırılmamış ya da kapatılmış) istek olduğu gibi ağa gider. */
  function passThrough(kind: RequestKind, event: WorkerFetchEvent): Promise<Response> {
    return kind === "shell" || kind === "page" ? networkFor(event) : deps.fetch(event.request);
  }

  async function respond(kind: RequestKind, event: WorkerFetchEvent): Promise<Response> {
    const meta = await readMeta();
    if (!isActive(meta)) return passThrough(kind, event);
    switch (kind) {
      case "shell":
        return handleShell(meta, event).catch(() => deps.fetch(event.request));
      case "page":
        return handlePage(meta, event).catch(() => deps.fetch(event.request));
      case "rsc":
        return handleRsc(event);
      case "asset":
        return handleAsset(meta, event);
      case "share-post":
        return handleSharePost(event).catch(() => redirect(shareProblemHref("failed")));
      case "share-get":
        return handleShareGet(event);
      default:
        return deps.fetch(event.request);
    }
  }

  return {
    deleteAllAppCaches,

    /** Etkinleşme: süresi geçmiş paylaşılan fotoğraf atılır (sürüm döngüsü yapılandırma mesajıyla yapılır). */
    async activate(): Promise<void> {
      await pruneShared().catch(() => undefined);
    },

    /** İstek bu worker'ın işiyse cevabın sözü; değilse null (tarayıcı kendisi ağa gider). */
    handleFetch(event: WorkerFetchEvent): Promise<Response> | null {
      const kind = classifyRequest(event.request, origin);
      if (kind === "pass") return null;
      return respond(kind, event);
    },

    /** Sayfadan gelen mesaj; iş varsa söz döner (worker o sürede kapanmasın). */
    handleMessage(data: unknown): Promise<void> | null {
      const message = parseWorkerMessage(data);
      if (!message) return null;
      if (message.type === CONFIG_MESSAGE) return configure(message.build, message.caching).catch(() => undefined);
      if (message.type === LOGOUT_MESSAGE) return forgetUser().catch(() => undefined);
      if (message.type === SHELL_READY_MESSAGE) return shellReady(message.userId).catch(() => undefined);
      return null;
    },
  };
}

export type WorkerCore = ReturnType<typeof createWorkerCore>;
