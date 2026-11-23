// İlerleme + kabuk + genel sayfalar UI denetimi için ortak yardımcılar (yalnız bu klasörün spec'leri kullanır).
// Ekran görüntüleri CSS pikselinde (scale: "css") alınır; ölçümler `_olcum/<ad>.json`'a yazılır.

import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { devices, type Browser, type BrowserContext, type BrowserContextOptions, type Page } from "@playwright/test";
import { newLiveContext } from "../../fixtures.ts";
import { repoRoot } from "../../paths.ts";
import { liveBaseURL } from "../../session-store.ts";
import { installWriteShield, type WriteShield } from "../../write-shield.ts";

export const SHOTS = join(repoRoot(), ".claude", "arastirma", "ui-denetim", "shots", "ilerleme-kabuk");
export const MEASURE_DIR = join(SHOTS, "_olcum");
export const NOTES_FILE = join(SHOTS, "_olcum", "_notlar.jsonl");

export type Vp = { key: string; width: number; height: number; mobile: boolean; touch: boolean; dpr: number };

export const VIEWPORTS: Vp[] = [
  { key: "360", width: 360, height: 800, mobile: true, touch: true, dpr: 3 },
  { key: "393", width: 393, height: 873, mobile: true, touch: true, dpr: 3 },
  { key: "412", width: 412, height: 915, mobile: true, touch: true, dpr: 3 },
  { key: "768", width: 768, height: 1024, mobile: false, touch: true, dpr: 2 },
  { key: "1023", width: 1023, height: 768, mobile: false, touch: false, dpr: 1 },
  { key: "1024", width: 1024, height: 768, mobile: false, touch: false, dpr: 1 },
  { key: "1280", width: 1280, height: 800, mobile: false, touch: false, dpr: 1 },
];

export const vp = (key: string) => {
  const found = VIEWPORTS.find((item) => item.key === key);
  if (!found) throw new Error(`Bilinmeyen genişlik: ${key}`);
  return found;
};

export type Theme = "acik" | "koyu";
export type Density = "Rahat" | "Dengeli" | "Kompakt";

const MOBILE_UA = devices["Pixel 7"].userAgent;

export function contextOptions(v: Vp, theme: Theme): BrowserContextOptions {
  return {
    viewport: { width: v.width, height: v.height },
    screen: { width: v.width, height: v.height },
    isMobile: v.mobile,
    hasTouch: v.touch,
    deviceScaleFactor: v.dpr,
    locale: "tr-TR",
    timezoneId: "Europe/Istanbul",
    colorScheme: theme === "koyu" ? "dark" : "light",
    ...(v.mobile ? { userAgent: MOBILE_UA } : {}),
  };
}

/**
 * Oturumlu (varsayılan) ya da oturumsuz temiz context; ikisinde de yazma kalkanı vardır. Görünüm ve yoğunluk her
 * belge açılışından önce `localStorage lumimate:settings`'e yazılır (yalnız tarayıcı; sunucuya yazmaz).
 */
export async function auditContext(
  browser: Browser,
  v: Vp,
  opts: { theme?: Theme; density?: Density; label: string; clean?: boolean },
): Promise<{ context: BrowserContext; shield: WriteShield; page: Page }> {
  const theme = opts.theme ?? "acik";
  const options = contextOptions(v, theme);
  let context: BrowserContext;
  let shield: WriteShield;
  if (opts.clean) {
    const baseURL = liveBaseURL();
    // Dikkat: fixtures.ts'in `test`'i içinde browser.newContext() test'in `use` seçeneklerini (fixture'ın canlı
    // oturumlu storageState'i dahil) varsayılan alır; oturumsuz context için storageState açıkça boşaltılır.
    context = await browser.newContext({ ...options, baseURL, serviceWorkers: "block", storageState: { cookies: [], origins: [] } });
    shield = await installWriteShield(context, { appOrigin: baseURL, label: opts.label });
  } else {
    ({ context, shield } = await newLiveContext(browser, { ...options, label: opts.label }));
  }
  await context.addInitScript(
    ({ appearance, density }) => {
      try {
        const raw = window.localStorage.getItem("lumimate:settings");
        const current = raw ? JSON.parse(raw) : {};
        window.localStorage.setItem("lumimate:settings", JSON.stringify({ ...current, appearanceMode: appearance, density }));
      } catch {
        // depolama kapalı
      }
    },
    { appearance: theme === "koyu" ? "Karanlık" : "Aydınlık", density: opts.density ?? "Dengeli" },
  );
  const page = await context.newPage();
  return { context, shield, page };
}

/** Sayfa açılışı: ağ dinginleşsin, animasyonlar otursun. */
export async function settle(page: Page, ms = 1800) {
  await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => undefined);
  await page.evaluate(() => document.fonts?.ready).catch(() => undefined);
  await page.waitForTimeout(ms);
}

/**
 * İlerleme sayfasının verisi gelene kadar bekler (`main[aria-busy=false]`: seri/rapor, profil ve öneriler hazır).
 * Gelmezse false döner ve not düşülür (eşzamanlı ajanlar yüzünden ağ yavaş olabilir).
 */
export async function waitProgressReady(page: Page, timeout = 45_000) {
  try {
    await page.locator('main[aria-labelledby="progress-title"][aria-busy="false"]').waitFor({ timeout });
    return true;
  } catch {
    return false;
  }
}

/** Kabukta profil (avatar baş harfleri) gelene kadar bekler (mobil). */
export async function waitShellReady(page: Page, timeout = 30_000) {
  try {
    await page.waitForFunction(
      () => {
        const avatar = document.querySelector('header[aria-label="Üst bar"] a[aria-label="Profil ve ayarlar"]');
        const side = document.querySelector('aside[aria-label="Kenar menüsü"]');
        const mobile = window.innerWidth < 1024;
        if (mobile) return Boolean(avatar && avatar.querySelector("span[aria-hidden='true']")?.textContent?.trim());
        return Boolean(side && /Rank/.test((side as HTMLElement).innerText));
      },
      undefined,
      { timeout },
    );
    return true;
  } catch {
    return false;
  }
}

export async function shot(page: Page, name: string, opts: { fullPage?: boolean } = {}) {
  mkdirSync(SHOTS, { recursive: true });
  const path = join(SHOTS, `${name}.png`);
  await page.screenshot({ path, fullPage: opts.fullPage ?? false, scale: "css" });
  return path;
}

/**
 * Tam sayfa görüntüsü, sabit kabuk (üst bar, Lumi adası, alt nav, solma bantları) gizlenerek: Chromium tam sayfa
 * çekiminde sabit öğeler görüntünün ortasında, ilk viewport konumunda kalır ve yanıltır. Kabuğun içerikle ilişkisi
 * ayrı viewport çekimleriyle (üst/son) görülür.
 */
export async function shotFullClean(page: Page, name: string) {
  const handle = await page.addStyleTag({
    content:
      'nav[aria-label="Ana menü"], header[aria-label="Üst bar"], [class*="_fadeTop"], [class*="_fadeBottom"] { display: none !important; }',
  });
  await page.waitForTimeout(100);
  const path = await shot(page, name, { fullPage: true });
  await handle.evaluate((node) => (node as Element).remove());
  // Gizlenen ada geri gelince genişliğini yeniden ölçüp 620 ms'lik geçişle açılır; sonraki çekim geçişe denk gelmesin.
  await page.waitForTimeout(1500);
  return path;
}

export function saveMeasure(name: string, data: unknown) {
  mkdirSync(MEASURE_DIR, { recursive: true });
  writeFileSync(join(MEASURE_DIR, `${name}.json`), JSON.stringify(data, null, 2));
}

export function note(entry: Record<string, unknown>) {
  mkdirSync(MEASURE_DIR, { recursive: true });
  appendFileSync(NOTES_FILE, `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
}

export function shieldSummary(shield: WriteShield) {
  return shield.blocked.map((entry) => ({
    category: entry.category,
    method: entry.method,
    target: entry.rpc ?? entry.table ?? new URL(entry.url).pathname,
    fakeStatus: entry.fakeStatus,
  }));
}

/**
 * Tarayıcıda ölçüm. `scope` verilirse (CSS seçici) yalnız onun içi taranır (ör. açık panel). Dokunma hedefleri için
 * görünür kutu 44'ten küçükse gerçek vuruş alanı elementFromPoint ile yoklanır (pseudo-element büyütmesi dahil).
 */
export async function measure(page: Page, opts: { scope?: string; probeTargets?: boolean; chrome?: boolean } = {}) {
  return page.evaluate(measureInPage, { scope: opts.scope ?? null, probeTargets: opts.probeTargets ?? true, chrome: opts.chrome ?? true });
}

function measureInPage(args: { scope: string | null; probeTargets: boolean; chrome: boolean }) {
  const de = document.documentElement;
  const vw = de.clientWidth;
  const vh = window.innerHeight;
  const root: Element = (args.scope && document.querySelector(args.scope)) || document.body;
  const round = (n: number) => Math.round(n * 10) / 10;

  function cls(el: Element) {
    const c = typeof el.className === "string" ? el.className : (el.getAttribute("class") ?? "");
    const parts = c.split(/\s+/).filter(Boolean);
    const mod = parts.filter((p) => /^[A-Za-z0-9-]{4,8}_[A-Za-z]/.test(p) || p.includes("__")).slice(0, 2);
    return mod.length ? mod.join(".") : parts.slice(0, 2).join(".");
  }
  function desc(el: Element) {
    const label =
      el.getAttribute("aria-label") ||
      (el as HTMLElement).innerText?.replace(/\s+/g, " ").trim().slice(0, 50) ||
      el.getAttribute("title") ||
      el.getAttribute("placeholder") ||
      "";
    return `${el.tagName.toLowerCase()}${cls(el) ? "." + cls(el) : ""} «${label}»`;
  }
  function isShown(el: Element) {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    let node: Element | null = el;
    while (node) {
      const cs = getComputedStyle(node);
      if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) < 0.05) return false;
      if (node.hasAttribute("inert")) return false;
      node = node.parentElement;
    }
    return true;
  }
  function isFixedChain(el: Element) {
    let node: Element | null = el;
    while (node) {
      const p = getComputedStyle(node).position;
      if (p === "fixed" || p === "sticky") return true;
      node = node.parentElement;
    }
    return false;
  }

  const result: Record<string, unknown> = {
    url: location.pathname + location.search,
    vw,
    vh,
    scrollWidth: de.scrollWidth,
    hOverflow: de.scrollWidth - de.clientWidth,
    bodyScrollWidth: document.body.scrollWidth,
    docHeight: de.scrollHeight,
    density: de.dataset.density ?? null,
    appearance: de.dataset.appearance ?? null,
    scope: args.scope,
  };

  // --- Dokunma hedefleri ---
  const interactiveSel =
    "a[href], button, input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=switch], [role=checkbox], [role=radio], [role=link], [role=option], summary";
  const interactive = Array.from(root.querySelectorAll(interactiveSel)).filter(
    (el) => isShown(el) && !el.closest(".sr-only") && !(el.parentElement && el.parentElement.closest(interactiveSel)),
  );
  const savedX = window.scrollX;
  const savedY = window.scrollY;
  const small: Array<Record<string, unknown>> = [];
  const rects = new Map<Element, { x: number; y: number; w: number; h: number; fixed: boolean; effW: number; effH: number }>();

  for (const el of interactive) {
    const fixed = isFixedChain(el);
    let r = el.getBoundingClientRect();
    let effW = r.width;
    let effH = r.height;
    if (args.probeTargets && (r.width < 44 || r.height < 44)) {
      if (!fixed) (el as HTMLElement).scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" as ScrollBehavior });
      r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const hits = (x: number, y: number) => {
        if (x < 0 || y < 0 || x >= vw || y >= vh) return false;
        const hit = document.elementFromPoint(x, y);
        return Boolean(hit && (hit === el || el.contains(hit)));
      };
      if (hits(cx, cy)) {
        let l = 0;
        while (l < 40 && hits(cx - l - 1, cy)) l += 1;
        let rr = 0;
        while (rr < 40 && hits(cx + rr + 1, cy)) rr += 1;
        let u = 0;
        while (u < 40 && hits(cx, cy - u - 1)) u += 1;
        let d = 0;
        while (d < 40 && hits(cx, cy + d + 1)) d += 1;
        effW = l + rr + 1;
        effH = u + d + 1;
      } else {
        effW = -1;
        effH = -1;
      }
    }
    const docR = el.getBoundingClientRect();
    rects.set(el, {
      x: docR.left + (fixed ? 0 : window.scrollX),
      y: docR.top + (fixed ? 0 : window.scrollY),
      w: docR.width,
      h: docR.height,
      fixed,
      effW,
      effH,
    });
    const minSide = Math.min(effW < 0 ? r.width : effW, effH < 0 ? r.height : effH);
    if (r.width < 44 || r.height < 44) {
      small.push({
        el: desc(el),
        box: `${round(r.width)}x${round(r.height)}`,
        hit: effW < 0 ? "yoklanamadı (üstünde başka öğe)" : `${effW}x${effH}`,
        under44: minSide < 44,
      });
    }
  }
  window.scrollTo({ left: savedX, top: savedY, behavior: "instant" as ScrollBehavior });
  result.interactiveCount = interactive.length;
  result.smallTargets = small.filter((item) => item.under44);
  result.smallBoxButHitOk = small.filter((item) => !item.under44).length;

  // Yakın komşu tıklanabilirler (< 8 px), en az biri 44'ten küçükse.
  const close: Array<Record<string, unknown>> = [];
  const list = Array.from(rects.entries());
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      const [a, ra] = list[i];
      const [b, rb] = list[j];
      if (ra.fixed !== rb.fixed) continue;
      if (a.contains(b) || b.contains(a)) continue;
      const dx = Math.max(rb.x - (ra.x + ra.w), ra.x - (rb.x + rb.w), 0);
      const dy = Math.max(rb.y - (ra.y + ra.h), ra.y - (rb.y + rb.h), 0);
      const overlapX = dx === 0;
      const overlapY = dy === 0;
      if (!overlapX && !overlapY) continue;
      const gap = overlapX ? dy : dx;
      const aSmall = Math.min(ra.effW > 0 ? ra.effW : ra.w, ra.effH > 0 ? ra.effH : ra.h) < 44;
      const bSmall = Math.min(rb.effW > 0 ? rb.effW : rb.w, rb.effH > 0 ? rb.effH : rb.h) < 44;
      if (gap < 8 && (aSmall || bSmall)) close.push({ a: desc(a), b: desc(b), gap: round(gap) });
    }
  }
  result.closeTargets = close.slice(0, 40);

  // --- Metin: kırpılma, taşma, küçük yazı, dar satır aralığı, üst üste binme ---
  const textEls = Array.from(root.querySelectorAll("*")).filter((el) => {
    if (!(el instanceof HTMLElement) && !(el instanceof SVGTextElement)) return false;
    if (el.closest(".sr-only, [hidden], script, style, noscript")) return false;
    const own = Array.from(el.childNodes).some((n) => n.nodeType === 3 && (n.textContent ?? "").trim().length > 0);
    return own && isShown(el);
  });
  const truncated: Array<Record<string, unknown>> = [];
  const offscreen: Array<Record<string, unknown>> = [];
  const tinyFont: Record<string, number> = {};
  const tightLines: Array<Record<string, unknown>> = [];
  const fontHist: Record<string, number> = {};
  for (const el of textEls) {
    const cs = getComputedStyle(el);
    const fs = parseFloat(cs.fontSize);
    fontHist[String(Math.round(fs))] = (fontHist[String(Math.round(fs))] ?? 0) + 1;
    const text = (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
    if (fs < 12) tinyFont[`${text} (${fs}px)`] = fs;
    if (el instanceof HTMLElement) {
      const clipsX = cs.textOverflow === "ellipsis" || ["hidden", "clip"].includes(cs.overflowX);
      if (clipsX && el.scrollWidth > el.clientWidth + 1) {
        truncated.push({ el: desc(el), text, scrollW: el.scrollWidth, clientW: el.clientWidth, ellipsis: cs.textOverflow === "ellipsis" });
      }
      const clamp = cs.getPropertyValue("-webkit-line-clamp");
      if (clamp && clamp !== "none" && el.scrollHeight > el.clientHeight + 1) {
        truncated.push({ el: desc(el), text, clamp, scrollH: el.scrollHeight, clientH: el.clientHeight });
      }
      const lh = cs.lineHeight === "normal" ? fs * 1.2 : parseFloat(cs.lineHeight);
      const r = el.getBoundingClientRect();
      if (r.height > lh * 1.6 && lh / fs < 1.2) tightLines.push({ el: desc(el), text, fontSize: fs, lineHeight: lh, ratio: round(lh / fs) });
    }
    const r = el.getBoundingClientRect();
    if (r.right > vw + 1 || r.left < -1) {
      // Yatay kaydırılan kap içindeyse kasıtlıdır.
      let scroller = el.parentElement;
      let intentional = false;
      while (scroller) {
        const s = getComputedStyle(scroller);
        if (["auto", "scroll"].includes(s.overflowX) && scroller.scrollWidth > scroller.clientWidth) {
          intentional = true;
          break;
        }
        scroller = scroller.parentElement;
      }
      if (!intentional) offscreen.push({ el: desc(el), text, left: round(r.left), right: round(r.right) });
    }
  }
  result.fontHistogram = fontHist;
  result.truncated = truncated.slice(0, 40);
  result.offscreenText = offscreen.slice(0, 20);
  result.tinyFont = Object.keys(tinyFont).slice(0, 30);
  result.tightLines = tightLines.slice(0, 20);

  // Üst üste binen metin satırları: metin düğümlerinin satır kutuları (Range.getClientRects) karşılaştırılır; sabit
  // kabuk (nav/bar) ile kayan içerik karşılaştırılmaz (kaydırınca zaten altından geçer).
  type LineBox = { el: Element; fixed: boolean; r: DOMRect };
  const lines: LineBox[] = [];
  for (const el of textEls) {
    const fixed = isFixedChain(el);
    for (const node of Array.from(el.childNodes)) {
      if (node.nodeType !== 3 || !(node.textContent ?? "").trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const r of Array.from(range.getClientRects())) {
        if (r.width > 2 && r.height > 2) lines.push({ el, fixed, r });
      }
    }
  }
  const overlaps: Array<Record<string, unknown>> = [];
  for (let i = 0; i < lines.length && overlaps.length < 20; i += 1) {
    for (let j = i + 1; j < lines.length; j += 1) {
      const a = lines[i];
      const b = lines[j];
      if (a.el === b.el || a.fixed !== b.fixed) continue;
      const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
      const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      // Satır kutusu yazı tipinin tam yüksekliğidir; komşu satırların 1-3 px değmesi normaldir.
      if (w > 2 && h > 4 && w * h > 30) {
        overlaps.push({ a: desc(a.el), b: desc(b.el), w: round(w), h: round(h) });
        if (overlaps.length >= 20) break;
      }
    }
  }
  result.textOverlaps = overlaps;

  // Kartların içindeki metnin kart kenarına en yakın mesafesi (< 12 px ise listelenir).
  const cards = Array.from(root.querySelectorAll(".glass-card, .glass-tint, [class*='card']")).filter(
    (el) => isShown(el) && el.getBoundingClientRect().width > 120,
  );
  const tightCards: Array<Record<string, unknown>> = [];
  for (const card of cards) {
    const cr = card.getBoundingClientRect();
    const cs = getComputedStyle(card);
    let min = Infinity;
    let worst = "";
    for (const el of textEls) {
      if (!card.contains(el)) continue;
      const r = el.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(el);
      const tr = range.getBoundingClientRect();
      const box = tr.width > 0 ? tr : r;
      const inset = Math.min(box.left - cr.left, cr.right - box.right, box.top - cr.top, cr.bottom - box.bottom);
      if (inset < min) {
        min = inset;
        worst = (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
      }
    }
    if (min < 12)
      tightCards.push({ card: desc(card).slice(0, 80), padding: cs.padding, minTextInset: round(min), worstText: worst, size: `${round(cr.width)}x${round(cr.height)}` });
  }
  result.tightCards = tightCards.slice(0, 20);

  // --- Sabit kabuk: alt nav / üst bar ile içerik ilişkisi ---
  if (args.chrome) {
    const nav = document.querySelector('nav[aria-label="Ana menü"]');
    const bar = document.querySelector('header[aria-label="Üst bar"]');
    const main = document.querySelector("main");
    const chrome: Record<string, unknown> = {};
    if (nav && isShown(nav)) {
      const nr = nav.getBoundingClientRect();
      chrome.nav = { top: round(nr.top), bottom: round(nr.bottom), left: round(nr.left), width: round(nr.width), height: round(nr.height) };
      const links = Array.from(nav.querySelectorAll("a"));
      chrome.navLinks = links.map((a) => {
        const r = a.getBoundingClientRect();
        return { label: a.getAttribute("aria-label"), current: a.getAttribute("aria-current"), w: round(r.width), h: round(r.height), left: round(r.left) };
      });
      const labels = Array.from(nav.querySelectorAll("span[aria-hidden='true']")).filter((s) => (s.textContent ?? "").trim());
      chrome.navLabels = labels.map((s) => {
        const r = s.getBoundingClientRect();
        const cs = getComputedStyle(s);
        return { text: s.textContent, w: round(r.width), left: round(r.left), opacity: cs.opacity, mask: cs.maskImage?.slice(0, 60) };
      });
    }
    if (bar) {
      const parts = Array.from(bar.querySelectorAll("a, button")).filter(isShown);
      chrome.bar = parts.map((p) => {
        const r = p.getBoundingClientRect();
        return { el: desc(p), x: round(r.left), y: round(r.top), w: round(r.width), h: round(r.height) };
      });
    }
    if (main) {
      // Sayfa sonuna kaydır: içeriğin son görünür öğesi alt nav'ın üstünde mi?
      const maxY = de.scrollHeight - vh;
      window.scrollTo({ top: maxY, behavior: "instant" as ScrollBehavior });
      const all = Array.from(main.querySelectorAll("*")).filter((el) => isShown(el) && !isFixedChain(el));
      let lastBottom = -Infinity;
      let lastEl = "";
      for (const el of all) {
        const r = el.getBoundingClientRect();
        if (r.bottom > lastBottom) {
          lastBottom = r.bottom;
          lastEl = desc(el);
        }
      }
      chrome.atBottom = { scrollY: round(window.scrollY), lastContentBottom: round(lastBottom), lastEl };
      if (nav && isShown(nav)) {
        const nr = nav.getBoundingClientRect();
        chrome.atBottom = { ...(chrome.atBottom as object), navTop: round(nr.top), clearanceAboveNav: round(nr.top - lastBottom) };
        const covered = Array.from(main.querySelectorAll(interactiveSel))
          .filter((el) => isShown(el) && !isFixedChain(el))
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return r.bottom > nr.top + 1 && r.top < nr.bottom;
          })
          .map(desc);
        chrome.coveredByNavAtBottom = covered;
      }
      window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
      const first = Array.from(main.querySelectorAll("*")).find((el) => isShown(el) && !isFixedChain(el) && !el.closest(".sr-only"));
      if (first) chrome.firstContentTop = round(first.getBoundingClientRect().top);
      window.scrollTo({ left: savedX, top: savedY, behavior: "instant" as ScrollBehavior });
    }
    result.chrome = chrome;
  }
  return result;
}

/** Sayfayı yavaşça sona kaydırır (tembel yüklenen ve görünür olunca canlanan öğeler için). */
export async function scrollThrough(page: Page) {
  await page.evaluate(async () => {
    const step = Math.max(200, Math.floor(window.innerHeight * 0.8));
    for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
      window.scrollTo({ top: y, behavior: "instant" as ScrollBehavior });
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" as ScrollBehavior });
    await new Promise((resolve) => setTimeout(resolve, 300));
  });
}

export async function scrollToBottom(page: Page) {
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" as ScrollBehavior }));
  await page.waitForTimeout(500);
}

export async function scrollToTop(page: Page) {
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior }));
  await page.waitForTimeout(300);
}
