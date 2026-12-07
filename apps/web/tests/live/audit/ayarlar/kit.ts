// Ayarlar ekranı UI denetimi için yardımcılar: viewport matrisi, tema/görünüm ayarı (yalnız localStorage), ekran görüntüsü,
// tarayıcıda ölçüm ve okuma cevaplarını değiştiren sahte veriler. Veri yazan hiçbir düğmeye basılmaz; yazmalar zaten
// fixtures.ts'teki kalkandan geçer. `route.continue()` kullanılmaz (kalkanı atlar): sahte cevaplar `fulfill`, diğerleri
// `fallback` ile kalkana bırakılır.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Browser, BrowserContext, BrowserContextOptions, Locator, Page } from "@playwright/test";
import { newLiveContext } from "../../fixtures.ts";
import { repoRoot } from "../../paths.ts";

export const SHOTS_DIR = join(repoRoot(), ".claude", "arastirma", "ui-denetim", "shots", "ayarlar");
// Ölçümler (kişisel metin parçaları içerebilir): gitignore'daki test-results altında.
export const DATA_DIR = join(repoRoot(), "test-results", "live-ayarlar", "olcum");

export type ViewportSpec = { id: string; width: number; height: number; phone: boolean; touch: boolean; dpr: number };

export const VIEWPORTS: Record<string, ViewportSpec> = {
  "360": { id: "360", width: 360, height: 800, phone: true, touch: true, dpr: 3 },
  "393": { id: "393", width: 393, height: 873, phone: true, touch: true, dpr: 3 },
  "412": { id: "412", width: 412, height: 915, phone: true, touch: true, dpr: 3 },
  "768": { id: "768", width: 768, height: 1024, phone: false, touch: true, dpr: 2 },
  "1280": { id: "1280", width: 1280, height: 800, phone: false, touch: false, dpr: 1 },
};

export type Theme = "acik" | "koyu";

export type LocalSettings = {
  density?: "Rahat" | "Dengeli" | "Kompakt";
  reduceTransparency?: boolean;
  reduceMotion?: boolean;
};

/** none: headless varsayılanı (izin reddedilmiş görünür); off: izin sorulmamış; on: izin + abonelik var (taklit). */
export type PushStub = "none" | "off" | "on" | "denied";

export function contextOptions(vp: ViewportSpec, theme: Theme): BrowserContextOptions {
  return {
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: vp.dpr,
    isMobile: vp.phone,
    hasTouch: vp.touch,
    locale: "tr-TR",
    timezoneId: "Europe/Istanbul",
    reducedMotion: "reduce",
    colorScheme: theme === "koyu" ? "dark" : "light",
  };
}

export type AuditCtx = { context: BrowserContext; page: Page; shield: Awaited<ReturnType<typeof newLiveContext>>["shield"] };

/**
 * Canlı oturumlu context + sayfa. Tema ve görünüm ayarı uygulamanın kendi localStorage anahtarına yazılır (sunucuya
 * gitmez). `push`: bildirim durumunu tarayıcı tarafında taklit eder (izin/abonelik; hiçbir abonelik yazılmaz).
 */
export async function openAudit(
  browser: Browser,
  vp: ViewportSpec,
  theme: Theme,
  label: string,
  opts: { settings?: LocalSettings; push?: PushStub } = {},
): Promise<AuditCtx> {
  const { context, shield } = await newLiveContext(browser, { ...contextOptions(vp, theme), label: `ayarlar:${label}` });
  const appearanceMode = theme === "koyu" ? "Karanlık" : "Aydınlık";
  await context.addInitScript(
    ({ mode, extra }) => {
      try {
        localStorage.setItem("lumimate:settings", JSON.stringify({ appearanceMode: mode, ...extra }));
      } catch {
        /* depolama yoksa tema sistemde kalır */
      }
    },
    { mode: appearanceMode, extra: opts.settings ?? {} },
  );
  if (opts.push === "on" || opts.push === "denied" || opts.push === "off") {
    await context.addInitScript((state) => {
      try {
        Object.defineProperty(Notification, "permission", { get: () => state, configurable: true });
      } catch {
        /* yok */
      }
      if (state !== "granted") return;
      try {
        localStorage.setItem("lumimate:push-device", "1");
      } catch {
        /* yok */
      }
      const subscription = {
        endpoint: "https://push.invalid/denetim",
        options: {},
        toJSON() {
          return { endpoint: this.endpoint, keys: { p256dh: "denetim", auth: "denetim" } };
        },
        unsubscribe: async () => true,
      };
      const registration = {
        scope: "/",
        pushManager: { getSubscription: async () => subscription, subscribe: async () => subscription },
      };
      if (navigator.serviceWorker) {
        try {
          Object.defineProperty(navigator.serviceWorker, "getRegistration", { value: async () => registration, configurable: true });
        } catch {
          /* yok */
        }
      }
    }, opts.push === "on" ? "granted" : opts.push === "off" ? "default" : "denied");
  }
  await hideDevOverlay(context);
  const page = await context.newPage();
  return { context, page, shield };
}

/**
 * Yerel dev sunucusunda (LIVE_BASE_URL=localhost) Next'in geliştirme göstergesi (sol alttaki "Issue/Insight" rozeti)
 * görüntülerde panel düğmelerinin üstüne biner; uygulamanın parçası değildir, gizlenir. Canlı hedefte öğe yoktur.
 */
export async function hideDevOverlay(context: BrowserContext) {
  await context.addInitScript(() => {
    const add = () => {
      if (document.getElementById("lm-audit-hide-dev-overlay")) return;
      const style = document.createElement("style");
      style.id = "lm-audit-hide-dev-overlay";
      style.textContent = "nextjs-portal{display:none!important}";
      (document.head ?? document.documentElement).appendChild(style);
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", add, { once: true });
    else add();
  });
}

export async function settle(page: Page, ms = 700) {
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);
  await page.waitForTimeout(ms);
}

/** AI sekmesinin okumaları bitene kadar bekler (tercih satırları ve bellek değeri dolu, iskelet yok). */
export async function waitAiReady(page: Page, timeout = 25_000) {
  await page
    .waitForFunction(
      () => {
        const rows = Array.from(document.querySelectorAll('main button[aria-haspopup="dialog"]'));
        const labels = rows.map((row) => row.getAttribute("aria-label") ?? "");
        const prefLoading = labels.some((label) => /: yükleniyor$/.test(label));
        const memReady = labels.some((label) => /^Lumi'nin belleği: /.test(label));
        const busy = document.querySelector('main [aria-busy="true"]');
        return !prefLoading && memReady && !busy;
      },
      undefined,
      { timeout, polling: 250 },
    )
    .catch(() => undefined);
  await page.waitForTimeout(600);
}

export function shotName(surface: string, vp: ViewportSpec, theme: Theme) {
  return `${surface}__${vp.id}__${theme}.png`;
}

/** Gizli değerler (kişisel API anahtar ön eki, takvim adresi) her görüntüde maskelenir. */
export function secretMasks(page: Page): Locator[] {
  return [page.locator('[class*="apiPrefix"], [class*="apiCode"]:not([class*="apiCodeExample"])')];
}

export async function shot(page: Page, surface: string, vp: ViewportSpec, theme: Theme, opts: { full?: boolean; clip?: { x: number; y: number; width: number; height: number } } = {}) {
  mkdirSync(SHOTS_DIR, { recursive: true });
  const file = join(SHOTS_DIR, shotName(surface, vp, theme));
  await page.screenshot({
    path: file,
    fullPage: Boolean(opts.full),
    clip: opts.clip,
    scale: "css",
    animations: "disabled",
    caret: "hide",
    mask: secretMasks(page),
    maskColor: "#ff00ff",
  });
  return file;
}

export function saveData(name: string, data: unknown) {
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(join(DATA_DIR, name), JSON.stringify(data, null, 2));
}

// --- Sheet yardımcıları ------------------------------------------------------------------------------------------

export const OPEN_SHEET = 'section[role="dialog"].lm-sheet[data-state="open"]';

export async function waitSheet(page: Page) {
  const sheet = page.locator(OPEN_SHEET).last();
  await sheet.waitFor({ state: "visible", timeout: 10_000 });
  await page.waitForTimeout(800);
  return sheet;
}

/** Açık panelin içini en sona kaydırır. Kaydırma kabı panelin gövdesidir (.lm-sheet-body); eski yapıda panelin kendisi. */
export async function scrollSheetToEnd(page: Page) {
  await page.evaluate((selector) => {
    const sheets = document.querySelectorAll<HTMLElement>(selector);
    const sheet = sheets[sheets.length - 1];
    const scroller = sheet?.querySelector<HTMLElement>(".lm-sheet-body") ?? sheet;
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }, OPEN_SHEET);
  await page.waitForTimeout(400);
}

/** Paneli kapatır: görünürse başlıktaki "Kapat", değilse (<1024'te başlıkta kapat yok) Esc. Veri yazan düğmeye dokunmaz. */
export async function closeSheet(page: Page) {
  const sheet = page.locator(OPEN_SHEET).last();
  if (!(await sheet.count())) return;
  const close = sheet.getByRole("button", { name: "Kapat", exact: true }).first();
  if (await close.isVisible().catch(() => false)) await close.click({ timeout: 5_000 });
  else await page.keyboard.press("Escape");
  await page.locator(OPEN_SHEET).first().waitFor({ state: "detached", timeout: 5_000 }).catch(() => undefined);
  await page.waitForTimeout(700);
}

// --- Ölçüm --------------------------------------------------------------------------------------------------------

export type MeasureOptions = {
  /** Ölçülecek kök: "page" (main + kabuk) ya da "sheet" (açık panel). */
  scope: "page" | "sheet";
  /** false: metin parçaları kaydedilmez (gerçek bellek içeriği gibi kişisel veri). */
  captureText?: boolean;
};

/**
 * Tarayıcıda ölçer:
 * - document yatay taşması; viewport dışına taşan görünür öğeler
 * - etkin dokunma alanı < 44 (elementFromPoint ile merkezden dışa tarama; ::before/::after uzatmaları dahil)
 * - birbirine < 8 px yakın tıklanabilirler (sınır kutuları)
 * - kesilen metin (ellipsis/line-clamp/overflow ile scrollWidth > clientWidth)
 * - panel: boyut, iç kaydırma, kapat düğmesinin ve son düğmenin görünürlüğü
 * - sayfa: sabit üst/alt çubukların rect'i
 */
export async function measure(page: Page, opts: MeasureOptions) {
  return page.evaluate(
    ({ scope, captureText, sheetSelector }) => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const doc = document.documentElement;
      const sheets = document.querySelectorAll<HTMLElement>(sheetSelector);
      const sheet = scope === "sheet" ? (sheets[sheets.length - 1] ?? null) : null;
      const root: ParentNode = sheet ?? document;
      // Panelin kaydırma kabı gövdesidir (.lm-sheet-body); eski yapıda panelin kendisi.
      const scroller = sheet?.querySelector<HTMLElement>(".lm-sheet-body") ?? sheet;

      const clean = (value: string) =>
        value
          .replace(/[^\s@]+@[^\s@]+/g, "<e-posta>")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 70);
      const describe = (el: Element) => {
        const cls = typeof el.className === "string" ? el.className.split(/\s+/).filter(Boolean).slice(0, 4).join(".") : "";
        const label = el.getAttribute("aria-label") ?? "";
        const text = captureText ? (el as HTMLElement).innerText ?? el.textContent ?? "" : "";
        return { tag: el.tagName.toLowerCase(), cls, label: clean(label), text: clean(text) };
      };
      const rectOf = (el: Element) => {
        const r = el.getBoundingClientRect();
        return { x: Math.round(r.left * 10) / 10, y: Math.round(r.top * 10) / 10, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 };
      };
      const shown = (el: Element) => {
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return false;
        const own = getComputedStyle(el);
        // Saydam yerel girdiler (saat/select) kendi etiketlerinin içinde ölçülür; diğer saydam öğe görünmez sayılır.
        const transparentInput = (el.tagName === "INPUT" || el.tagName === "SELECT") && Boolean(el.closest("label"));
        if (!transparentInput && Number(own.opacity) < 0.02) return false;
        if (own.pointerEvents === "none" && el.matches("button, a, input, select, textarea, label, [role]")) return false;
        let node: Element | null = el;
        while (node) {
          const cs = getComputedStyle(node);
          if (cs.display === "none" || cs.visibility === "hidden") return false;
          if (node !== el && Number(cs.opacity) < 0.02) return false;
          if (node.hasAttribute("inert")) return false;
          node = node.parentElement;
        }
        return true;
      };
      const inSheetScope = (el: Element) => (sheet ? sheet.contains(el) : !el.closest(sheetSelector));

      // --- etkileşimli hedefler
      const targetSel =
        'button, a[href], input:not([type="hidden"]), select, textarea, [role="switch"], [role="button"], [role="tab"], [role="checkbox"], [role="radio"], summary, label';
      const raw = Array.from(root.querySelectorAll(targetSel)).filter((el) => inSheetScope(el) && shown(el));
      const targets = raw.filter((el) => {
        if (el.tagName === "LABEL") return Boolean(el.querySelector("input, select, textarea"));
        if (el.tagName === "INPUT" || el.tagName === "SELECT") {
          const r = el.getBoundingClientRect();
          if (r.width <= 2 || r.height <= 2) return false; // sr-only: etiket hedeftir
          // Saydam yerel girdi bir etiketin içindeyse etiket ölçülür.
          if (el.closest("label") && Number(getComputedStyle(el).opacity) < 0.02) return false;
        }
        return !(el.closest("label") && el.tagName !== "LABEL" && el.closest("label")?.querySelector("input,select") === el);
      });

      const savedScroll = { x: window.scrollX, y: window.scrollY, sheet: scroller?.scrollTop ?? 0 };
      const hits = (el: Element, x: number, y: number) => {
        if (x < 0 || y < 0 || x >= vw || y >= vh) return false;
        const at = document.elementFromPoint(x, y);
        return Boolean(at && (at === el || el.contains(at) || (el.tagName === "LABEL" && at.closest("label") === el)));
      };
      const small: unknown[] = [];
      const effective = new Map<Element, { w: number; h: number }>();
      for (const el of targets) {
        const r0 = el.getBoundingClientRect();
        if (r0.width >= 44 && r0.height >= 44) continue;
        (el as HTMLElement).scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" as ScrollBehavior });
        const r = el.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        if (!hits(el, cx, cy)) {
          small.push({ ...describe(el), rect: rectOf(el), note: "merkezde başka öğe (örtülü)" });
          continue;
        }
        let left = 0;
        let right = 0;
        let up = 0;
        let down = 0;
        while (left < 40 && hits(el, cx - left - 1, cy)) left += 1;
        while (right < 40 && hits(el, cx + right + 1, cy)) right += 1;
        while (up < 40 && hits(el, cx, cy - up - 1)) up += 1;
        while (down < 40 && hits(el, cx, cy + down + 1)) down += 1;
        const w = left + right + 1;
        const h = up + down + 1;
        effective.set(el, { w, h });
        if (w < 44 || h < 44) small.push({ ...describe(el), rect: rectOf(el), effective: { w, h } });
      }
      window.scrollTo(savedScroll.x, savedScroll.y);
      if (scroller) scroller.scrollTop = savedScroll.sheet;

      // --- yakın hedefler (sınır kutuları, aynı kaydırma konumunda)
      const boxes = targets.map((el) => ({ el, r: el.getBoundingClientRect() }));
      const close: unknown[] = [];
      for (let i = 0; i < boxes.length; i += 1) {
        for (let j = i + 1; j < boxes.length; j += 1) {
          const a = boxes[i];
          const b = boxes[j];
          if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
          const dx = Math.max(0, Math.max(a.r.left, b.r.left) - Math.min(a.r.right, b.r.right));
          const dy = Math.max(0, Math.max(a.r.top, b.r.top) - Math.min(a.r.bottom, b.r.bottom));
          const overlapX = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
          const overlapY = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
          // Yan yana (dikey örtüşme var) ya da üst üste (yatay örtüşme var) ve arada < 8 px.
          const sideBySide = overlapY > 0 && dx < 8;
          const stacked = overlapX > 0 && dy < 8;
          if ((sideBySide || stacked) && !(dx === 0 && dy === 0 && overlapX > 0 && overlapY > 0)) {
            close.push({ a: describe(a.el), b: describe(b.el), gapX: Math.round(dx * 10) / 10, gapY: Math.round(dy * 10) / 10, ra: rectOf(a.el), rb: rectOf(b.el) });
          } else if (overlapX > 0 && overlapY > 0) {
            close.push({ a: describe(a.el), b: describe(b.el), overlap: true, ra: rectOf(a.el), rb: rectOf(b.el) });
          }
        }
      }

      // --- kesilen metin ve viewport dışı
      const all = Array.from(root.querySelectorAll<HTMLElement>("*")).filter((el) => inSheetScope(el) && shown(el));
      const clipped: unknown[] = [];
      const offscreen: unknown[] = [];
      for (const el of all) {
        const cs = getComputedStyle(el);
        const hasText = Array.from(el.childNodes).some((n) => n.nodeType === 3 && (n.textContent ?? "").trim());
        const clampy = cs.textOverflow === "ellipsis" || cs.webkitLineClamp !== "none" || cs.overflowX === "hidden" || cs.overflow === "hidden" || cs.overflowX === "clip";
        const srOnly = el.classList.contains("sr-only") || el.clientWidth <= 1;
        if (hasText && clampy && !srOnly && (el.scrollWidth > el.clientWidth + 1 || (cs.webkitLineClamp !== "none" && el.scrollHeight > el.clientHeight + 1))) {
          clipped.push({ ...describe(el), sw: el.scrollWidth, cw: el.clientWidth, sh: el.scrollHeight, ch: el.clientHeight });
        }
        const r = el.getBoundingClientRect();
        if ((hasText || el.matches(targetSel)) && (r.right > vw + 0.5 || r.left < -0.5)) {
          offscreen.push({ ...describe(el), rect: rectOf(el) });
        }
      }

      // --- yazı boyutu < 16 olan form alanları
      const smallInputs = Array.from(root.querySelectorAll<HTMLElement>("input:not([type=hidden]):not([type=checkbox]):not([type=time]), textarea"))
        .filter((el) => inSheetScope(el) && shown(el) && parseFloat(getComputedStyle(el).fontSize) < 16)
        .map((el) => ({ ...describe(el), fontSize: getComputedStyle(el).fontSize }));

      // --- kabuk: sabit çubuklar
      const chrome = Array.from(document.querySelectorAll<HTMLElement>("nav, header, aside, [class*='topbar' i], [class*='bar' i]"))
        .filter((el) => shown(el) && ["fixed", "sticky"].includes(getComputedStyle(el).position))
        .map((el) => ({ ...describe(el), rect: rectOf(el), position: getComputedStyle(el).position, z: getComputedStyle(el).zIndex }));

      let sheetInfo: unknown = null;
      if (sheet) {
        const r = sheet.getBoundingClientRect();
        const closeBtn = sheet.querySelector('button[aria-label="Kapat"]');
        const buttons = Array.from(sheet.querySelectorAll("button")).filter(shown);
        const last = buttons[buttons.length - 1];
        const cs = getComputedStyle(sheet);
        sheetInfo = {
          rect: rectOf(sheet),
          scrollHeight: (scroller ?? sheet).scrollHeight,
          clientHeight: (scroller ?? sheet).clientHeight,
          scrollTop: (scroller ?? sheet).scrollTop,
          scrollable: (scroller ?? sheet).scrollHeight > (scroller ?? sheet).clientHeight + 1,
          padding: cs.padding,
          topGap: Math.round(r.top),
          bottomGap: Math.round(vh - r.bottom),
          closeButton: closeBtn ? rectOf(closeBtn) : null,
          lastButton: last ? { ...describe(last), rect: rectOf(last) } : null,
        };
      }

      return {
        viewport: { vw, vh },
        page: { scrollWidth: doc.scrollWidth, clientWidth: doc.clientWidth, scrollHeight: doc.scrollHeight, horizontalOverflow: doc.scrollWidth > doc.clientWidth },
        html: { appearance: doc.dataset.appearance, density: doc.dataset.density, reduceTransparency: doc.dataset.reduceTransparency ?? null },
        targetCount: targets.length,
        smallTargets: small,
        closeTargets: close,
        clippedText: clipped,
        offscreen,
        smallInputs,
        chrome,
        sheet: sheetInfo,
      };
    },
    { scope: opts.scope, captureText: opts.captureText !== false, sheetSelector: OPEN_SHEET },
  );
}

/**
 * Sayfanın sonuna kaydırıp en alttaki etkileşimli öğenin sabit alt gezinme çubuğuna (ve varsa toast'a) göre konumunu ölçer.
 * Kaydırma konumu ölçümden sonra başa döner.
 */
export async function bottomClearance(page: Page) {
  const result = await page.evaluate(async () => {
    window.scrollTo(0, document.documentElement.scrollHeight);
    await new Promise((resolve) => setTimeout(resolve, 350));
    const vh = window.innerHeight;
    const main = document.querySelector("main");
    const nav = document.querySelector<HTMLElement>('nav[aria-label="Ana menü"]');
    const navRect = nav && getComputedStyle(nav).display !== "none" ? nav.getBoundingClientRect() : null;
    const toast = Array.from(document.querySelectorAll<HTMLElement>('[role="status"], [role="alert"], [class*="toast" i]')).find(
      (el) => el.getBoundingClientRect().height > 20 && getComputedStyle(el).position === "fixed",
    );
    const targets = main
      ? Array.from(main.querySelectorAll<HTMLElement>("button, a[href], [role=switch]")).filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
        })
      : [];
    const last = targets.sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom)[0];
    const lastRect = last?.getBoundingClientRect();
    let coveredBy: string | null = null;
    if (lastRect) {
      const at = document.elementFromPoint(lastRect.left + lastRect.width / 2, lastRect.top + lastRect.height / 2);
      if (at && !(at === last || last.contains(at))) coveredBy = `${at.tagName.toLowerCase()}.${String(at.className).slice(0, 60)}`;
    }
    const mainRect = main?.getBoundingClientRect();
    const out = {
      vh,
      scrollY: window.scrollY,
      lastTarget: last ? { label: (last.getAttribute("aria-label") || last.innerText || "").replace(/[^\s@]+@[^\s@]+/g, "<e-posta>").trim().slice(0, 40), top: lastRect!.top, bottom: lastRect!.bottom } : null,
      mainBottom: mainRect?.bottom ?? null,
      navTop: navRect?.top ?? null,
      gapLastToNav: navRect && lastRect ? Math.round((navRect.top - lastRect.bottom) * 10) / 10 : null,
      toastTop: toast ? toast.getBoundingClientRect().top : null,
      coveredBy,
    };
    window.scrollTo(0, 0);
    return out;
  });
  await page.waitForTimeout(250);
  return result;
}

/** Ayar gruplarının dikey ritmi: bölüm başlığı → kart arası, kartlar arası, satır yükseklikleri ve iç dolgular. */
export async function settingsLayout(page: Page) {
  return page.evaluate(() => {
    const px = (v: string) => Math.round(parseFloat(v) * 10) / 10;
    const sections = Array.from(document.querySelectorAll<HTMLElement>("main section[aria-labelledby]"));
    const out = sections.map((section, index) => {
      const caption = section.querySelector<HTMLElement>("h2");
      const card = caption?.nextElementSibling as HTMLElement | null;
      const footer = card?.nextElementSibling as HTMLElement | null;
      const next = sections[index + 1];
      const cr = caption?.getBoundingClientRect();
      const kr = card?.getBoundingClientRect();
      const sr = section.getBoundingClientRect();
      const rows = card
        ? Array.from(card.children).map((child) => {
            const el = child as HTMLElement;
            const r = el.getBoundingClientRect();
            const cs = getComputedStyle(el);
            const text = (el.innerText || "").replace(/\s+/g, " ").trim().replace(/[^\s@]+@[^\s@]+/g, "<e-posta>").slice(0, 36);
            return { text, h: Math.round(r.height * 10) / 10, pt: px(cs.paddingTop), pb: px(cs.paddingBottom), pl: px(cs.paddingLeft), pr: px(cs.paddingRight) };
          })
        : [];
      return {
        title: caption?.textContent ?? "",
        captionFont: caption ? `${getComputedStyle(caption).fontSize}/${getComputedStyle(caption).lineHeight}` : null,
        captionToCard: cr && kr ? Math.round((kr.top - cr.bottom) * 10) / 10 : null,
        cardWidth: kr ? Math.round(kr.width) : null,
        cardLeft: kr ? Math.round(kr.left) : null,
        footerGap: footer && kr ? Math.round((footer.getBoundingClientRect().top - kr.bottom) * 10) / 10 : null,
        gapToNextSection: next ? Math.round((next.getBoundingClientRect().top - sr.bottom) * 10) / 10 : null,
        rows,
      };
    });
    const h1 = document.querySelector("main h1")?.getBoundingClientRect();
    const firstSection = sections[0]?.getBoundingClientRect();
    return { h1Bottom: h1?.bottom ?? null, firstSectionTop: firstSection?.top ?? null, sections: out };
  });
}

// --- Sahte okuma cevapları --------------------------------------------------------------------------------------

/** Yalnız GET (ya da salt-okunur POST) okumalarını değiştirir; diğer her istek kalkana düşer (`fallback`). */
export async function fakeRead(
  context: BrowserContext,
  pattern: string | RegExp,
  body: unknown,
  opts: { status?: number; methods?: string[] } = {},
) {
  const methods = opts.methods ?? ["GET"];
  await context.route(pattern, async (route) => {
    if (!methods.includes(route.request().method())) return route.fallback();
    const origin = route.request().headers().origin;
    await route.fulfill({
      status: opts.status ?? 200,
      contentType: "application/json; charset=utf-8",
      headers: origin
        ? { "access-control-allow-origin": origin, "access-control-allow-credentials": "true", "x-lumimate-audit-fake": "1" }
        : { "x-lumimate-audit-fake": "1" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
  });
}

/** Supabase okuma RPC'si (POST /rest/v1/rpc/<ad>) için sahte cevap; yalnız listelenen okuma adlarında kullanılır. */
export async function fakeReadRpc(context: BrowserContext, rpc: string, body: unknown, status = 200) {
  const allowed = new Set(["get_notification_settings", "get_calendar_feed", "list_personal_api_keys"]);
  if (!allowed.has(rpc)) throw new Error(`Okuma RPC'si değil: ${rpc}`);
  await context.route(`**/rest/v1/rpc/${rpc}*`, async (route) => {
    if (route.request().method() === "OPTIONS") return route.fallback();
    const origin = route.request().headers().origin;
    await route.fulfill({
      status,
      contentType: "application/json; charset=utf-8",
      headers: origin
        ? { "access-control-allow-origin": origin, "access-control-allow-credentials": "true", "x-lumimate-audit-fake": "1" }
        : { "x-lumimate-audit-fake": "1" },
      body: JSON.stringify(body),
    });
  });
}

export function shieldSummary(shield: AuditCtx["shield"]) {
  return {
    blocked: shield.blocked.map((entry) => ({
      category: entry.category,
      method: entry.method,
      target: entry.rpc ?? entry.table ?? new URL(entry.url).pathname,
      fakeStatus: entry.fakeStatus,
    })),
    unknownReadRpcs: [...shield.unknownReadRpcs],
  };
}
