import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { registerRouteHooks } from "./helpers/route-hooks.mjs";

// Root layout'un ön-boyama betiği (lib/pre-paint-script.ts) ve açılış introsu: gerçek betik, sahte bir tarayıcı
// ortamında (node:vm) çalıştırılır. Tema öznitelikleri ve theme-color; introyu yalnız kurulu uygulamanın soğuk
// açılışında, hareket azaltılmamışken ve hızlı giriş adresi değilken oynatma; durum çubuğunun dönüşü ve katmanın kalkışı.
// Ayrıca CSS, manifest ve üretilen görsellerin betikle tutarlılığı.
registerRouteHooks();

const { LAUNCH_INTRO, prePaintScript, themeColors } = await import("../../lib/pre-paint-script.ts");
const { LAUNCH_LOGO_PATH, PRECACHE_PATHS } = await import("../../lib/sw/rules.ts");
const { default: manifest } = await import("../../app/manifest.ts");

const WEB_ROOT = new URL("../../", import.meta.url);
const SPLASH = LAUNCH_INTRO.splashColor;

// ---------- Sahte tarayıcı ----------

function fakeElement(tag) {
  const attributes = new Map();
  const element = {
    tagName: tag.toUpperCase(),
    dataset: {},
    parentNode: null,
    children: [],
    classes: new Set(),
    classList: { add: (name) => element.classes.add(name) },
    setAttribute: (name, value) => attributes.set(name, String(value)),
    removeAttribute: (name) => attributes.delete(name),
    hasAttribute: (name) => attributes.has(name),
    getAttribute: (name) => (attributes.has(name) ? attributes.get(name) : null),
    get firstChild() {
      return element.children[0] ?? null;
    },
    insertBefore(child, reference) {
      if (child.parentNode) child.parentNode.children.splice(child.parentNode.children.indexOf(child), 1);
      const index = reference ? element.children.indexOf(reference) : -1;
      element.children.splice(index < 0 ? element.children.length : index, 0, child);
      child.parentNode = element;
      return child;
    },
    appendChild: (child) => element.insertBefore(child, null),
  };
  return element;
}

function fakeStorage(entries = {}, { broken = false } = {}) {
  const map = new Map(Object.entries(entries));
  const guard = () => {
    if (broken) throw new Error("SecurityError");
  };
  return {
    map,
    getItem: (key) => (guard(), map.has(key) ? map.get(key) : null),
    setItem: (key, value) => (guard(), map.set(key, String(value))),
  };
}

/**
 * Betiği verilen ortamda çalıştırır. media: eşleşen medya sorguları; settings: lumimate:settings; session:
 * sessionStorage içeriği.
 */
function run({
  path = "/dashboard/today",
  search = "",
  media = ["(display-mode: standalone)"],
  iosStandalone = undefined,
  settings = {},
  session = {},
  sessionBroken = false,
} = {}) {
  const html = fakeElement("html");
  const head = fakeElement("head");
  const listeners = new Map();
  const timers = [];
  const sessionStorage = fakeStorage(session, { broken: sessionBroken });
  const document = {
    documentElement: html,
    head,
    createElement: fakeElement,
    addEventListener: (type, listener) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(listener);
    },
    removeEventListener: (type, listener) => listeners.get(type)?.delete(listener),
  };
  const context = vm.createContext({
    document,
    navigator: { userAgent: "Mozilla/5.0 (Linux; Android 14) Chrome/150.0.0.0 Mobile Safari/537.36", standalone: iosStandalone },
    location: { pathname: path, search },
    matchMedia: (query) => ({ matches: media.includes(query), media: query }),
    localStorage: fakeStorage({ "lumimate:settings": JSON.stringify(settings) }),
    sessionStorage,
    MutationObserver: class {
      observe() {}
    },
    setTimeout: (callback, ms) => timers.push({ callback, ms }),
  });
  vm.runInContext(prePaintScript, context);

  const themeColor = () => head.children.find((child) => child.name === "theme-color")?.content ?? null;
  const fire = (type, animationName) => {
    for (const listener of [...(listeners.get(type) ?? [])]) listener({ animationName });
  };
  return {
    html,
    head,
    timers,
    session: sessionStorage.map,
    themeColor,
    fire,
    listenerCount: () => [...listeners.values()].reduce((sum, set) => sum + set.size, 0),
    playing: () => html.hasAttribute(LAUNCH_INTRO.attribute),
    preload: () => head.children.find((child) => child.rel === "preload") ?? null,
  };
}

const light = themeColors.light.toUpperCase();
const dark = themeColors.dark.toUpperCase();

// ---------- Tema (mevcut davranış) ----------

test("tema: temalı rotada ayarlar html'e yazılır, theme-color başa eklenir; temasız rotada açık renk", () => {
  const page = run({ media: [], settings: { appearanceMode: "Karanlık", density: "Rahat", reduceMotion: true } });
  assert.equal(page.html.dataset.appearance, "Karanlık");
  assert.equal(page.html.dataset.density, "Rahat");
  assert.equal(page.html.dataset.reduceMotion, "true");
  assert.ok(page.html.classes.has("lm-refract"), "Chromium'da cam kırılması");
  assert.equal(page.head.firstChild.name, "theme-color");
  assert.equal(page.themeColor(), dark);

  const plain = run({ path: "/onboarding", media: [], settings: { appearanceMode: "Karanlık" } });
  assert.equal(plain.html.dataset.appearance, undefined);
  assert.equal(plain.themeColor(), light);
});

// ---------- Açılış introsu ----------

test("intro: kurulu uygulamanın soğuk açılışında oynar; logo ön yüklenir, durum çubuğu açılış ekranının rengiyle başlar", () => {
  const page = run({ settings: { appearanceMode: "Karanlık" } });
  assert.ok(page.playing());
  assert.equal(page.session.get(LAUNCH_INTRO.sessionKey), "1");
  const preload = page.preload();
  assert.ok(preload, "logo ön yüklenir");
  assert.equal(preload.as, "image");
  assert.equal(preload.href, LAUNCH_LOGO_PATH);
  assert.equal(preload.fetchPriority, "high");
  assert.equal(page.themeColor(), SPLASH);

  // Lila zemin kalkınca durum çubuğu temaya döner; intro bitince öznitelik ve dinleyiciler kalkar.
  page.fire("animationend", "lmFade");
  assert.equal(page.themeColor(), SPLASH, "başka animasyonlar karışmaz");
  page.fire("animationend", LAUNCH_INTRO.toneAnimation);
  assert.equal(page.themeColor(), dark);
  assert.ok(page.playing());
  page.fire("animationend", LAUNCH_INTRO.doneAnimation);
  assert.ok(!page.playing());
  assert.equal(page.listenerCount(), 0);
  assert.equal(page.themeColor(), dark);
});

test("intro: iptal olursa (ör. hareketi azalt sonradan açıldı) ya da olay hiç gelmezse son çare zamanlayıcısıyla kalkar", () => {
  const cancelled = run({ settings: { appearanceMode: "Aydınlık" } });
  cancelled.fire("animationcancel", LAUNCH_INTRO.doneAnimation);
  assert.ok(!cancelled.playing());
  assert.equal(cancelled.themeColor(), light);

  const silent = run();
  const fallback = silent.timers.find((timer) => timer.ms === LAUNCH_INTRO.fallbackMs);
  assert.ok(fallback, "son çare zamanlayıcısı kurulur");
  assert.ok(LAUNCH_INTRO.fallbackMs >= 5000, "ilk boyama gecikse de introyu erken kesmez");
  fallback.callback();
  assert.ok(!silent.playing());
  assert.equal(silent.themeColor(), light);
});

test("intro: iOS ana ekran uygulamasında da (navigator.standalone) oynar", () => {
  assert.ok(run({ media: [], iosStandalone: true }).playing());
});

test("intro: yenileme, tarayıcı sekmesi, hareketi azalt ve hızlı giriş oynatmaz", () => {
  const reload = run({ session: { [LAUNCH_INTRO.sessionKey]: "1" } });
  assert.ok(!reload.playing(), "oturumun ikinci belgesi (yenileme, bfcache dışı geri dönüş)");
  assert.equal(reload.preload(), null);
  assert.equal(reload.themeColor(), light);

  const tab = run({ media: [] });
  assert.ok(!tab.playing(), "tarayıcı sekmesi");
  assert.equal(tab.session.size, 0, "tarayıcı sekmesi bayrak da yazmaz");

  const system = run({ media: ["(display-mode: standalone)", "(prefers-reduced-motion: reduce)"] });
  assert.ok(!system.playing(), "sistemde hareketi azalt");
  const app = run({ settings: { reduceMotion: true } });
  assert.ok(!app.playing(), "uygulamada hareketi azalt");

  for (const search of ["?add=task", "?add=meal&method=camera", "?view=week&add=meal"]) {
    const quick = run({ path: "/dashboard/nutrition", search });
    assert.ok(!quick.playing(), search);
  }

  // Oynamasa da soğuk açılış sayılır: aynı oturumda sonraki yenileme de oynatmaz.
  for (const page of [system, app]) assert.equal(page.session.get(LAUNCH_INTRO.sessionKey), "1");
});

test("intro: sessionStorage erişilemezse oynamaz, tema betiği yine çalışır", () => {
  const page = run({ sessionBroken: true, settings: { appearanceMode: "Karanlık" } });
  assert.ok(!page.playing());
  assert.equal(page.html.dataset.appearance, "Karanlık");
  assert.equal(page.themeColor(), dark);
});

// ---------- CSS, manifest ve görsellerle tutarlılık ----------

test("intro CSS'i betikle eşleşir: öznitelik, animasyon adları, logo yolu, hareketi azaltta gizli", () => {
  const css = readFileSync(new URL("app/globals.css", WEB_ROOT), "utf8");
  assert.match(css, /^\.lm-launch \{\s*display: none;/m, "katman varsayılan gizli");
  assert.ok(css.includes(`html[${LAUNCH_INTRO.attribute}] .lm-launch {`));
  for (const name of [LAUNCH_INTRO.toneAnimation, LAUNCH_INTRO.doneAnimation]) {
    assert.ok(css.includes(`@keyframes ${name} {`), name);
  }
  const root = css.slice(css.indexOf(`html[${LAUNCH_INTRO.attribute}] .lm-launch {`));
  const rootBlock = root.slice(0, root.indexOf("\n}\n"));
  assert.match(rootBlock, new RegExp(`${LAUNCH_INTRO.doneAnimation} var\\(--lm-launch-duration\\) linear forwards`));
  assert.match(rootBlock, new RegExp(`${LAUNCH_INTRO.toneAnimation} calc\\(`));
  const logoUrls = [...css.matchAll(/url\("(\/assets\/launch-[^"]+)"\)/g)].map((match) => match[1]);
  assert.ok(logoUrls.length >= 2, "logo ve ışık süpürmesinin maskesi");
  assert.deepEqual([...new Set(logoUrls)], [LAUNCH_LOGO_PATH]);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.lm-launch \{\s*display: none !important;/);
  assert.ok(css.includes("html[data-reduce-motion] .lm-launch {"));
  assert.ok(PRECACHE_PATHS.includes(LAUNCH_LOGO_PATH), "çevrimdışı soğuk açılış için ön önbellekte");
});

test("manifest: tek maskable ikon, 1024 px opak PNG (açılış ekranı küçük dosyayı büyütmesin); intro logosu kare WebP", () => {
  const icons = manifest().icons;
  const maskable = icons.filter((icon) => icon.purpose === "maskable");
  assert.equal(maskable.length, 1, "küçük bir maskable eklenirse Chrome açılış ekranı için onu seçer");
  const [icon] = maskable;
  assert.equal(icon.sizes, "1024x1024");
  const png = readFileSync(new URL(`public${icon.src}`, WEB_ROOT));
  assert.equal(png.subarray(1, 4).toString("ascii"), "PNG");
  assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, icon.sizes);
  assert.equal(png[25], 2, "renk tipi RGB: opak");
  for (const other of icons) {
    const bytes = readFileSync(new URL(`public${other.src}`, WEB_ROOT));
    assert.equal(`${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`, other.sizes, other.src);
  }
});
