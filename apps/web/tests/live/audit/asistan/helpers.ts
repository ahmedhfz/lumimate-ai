// Asistan denetimi ortak yardımcıları: context açma (tema, viewport), okuma uçlarını sahte veriyle doldurma, sayfa içi
// sahte sohbet akışı, ekran görüntüsü ve tarayıcıda ölçüm. Yazma isteklerinin hepsi yine kalkandan geçer; sahte
// cevaplar yalnız route.fulfill ya da sayfa içi fetch sarmalayıcısıyla verilir, gerçek uca hiçbir şey iletilmez.

import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Browser, BrowserContext, Page, Route } from "@playwright/test";
import { repoRoot } from "../../paths.ts";
import { newLiveContext } from "../../fixtures.ts";
import type { WriteShield } from "../../write-shield.ts";

// Çıktı klasörleri: denetim ("önce") varsayılanı; düzeltme doğrulaması ("sonra") ASISTAN_SHOT_DIR / ASISTAN_MEASURE_DIR
// ile başka klasöre yazar (önce görüntüleri ezilmez).
export const SHOT_DIR = process.env.ASISTAN_SHOT_DIR
  ? resolve(repoRoot(), process.env.ASISTAN_SHOT_DIR)
  : join(repoRoot(), ".claude", "arastirma", "ui-denetim", "shots", "asistan");
export const MEASURE_DIR = process.env.ASISTAN_MEASURE_DIR
  ? resolve(repoRoot(), process.env.ASISTAN_MEASURE_DIR)
  : join(repoRoot(), "test-results", "live-asistan-olcum");

export type Theme = "light" | "dark";
export type Viewport = { name: string; width: number; height: number; mobile: boolean };

export const VIEWPORTS: Record<string, Viewport> = {
  "360": { name: "360", width: 360, height: 800, mobile: true },
  "393": { name: "393", width: 393, height: 873, mobile: true },
  "412": { name: "412", width: 412, height: 915, mobile: true },
  "768": { name: "768", width: 768, height: 1024, mobile: false },
  "1280": { name: "1280", width: 1280, height: 800, mobile: false },
};

export type MockOptions = {
  /** GET /api/ai/chat cevabı (URL'e göre); null dönerse gerçek uç (okuma) kullanılır. */
  history?: (url: URL) => { status?: number; body: unknown; delayMs?: number } | null;
  /** GET /api/ai/usage cevabı. */
  usage?: unknown;
  /** POST /api/ai/chat sayfa içinde sahte akışa bağlanır (window.__lmPush / __lmEnd ile beslenir). */
  streamChat?: boolean;
  /**
   * /api/ai/** hiç gerçek uca gitmez (yerel sunucuda model anahtarı tanımlı): okuma uçları sahte boş cevap alır
   * (sohbet, hak, bellek), geri kalan her istek 503. Yukarıdaki history/usage sahteleri bundan önce eşleşir.
   */
  aiGuard?: boolean;
};

const GUARD_USAGE = { limit: 5, used: 0, remaining: 5, resetsAt: new Date(Date.now() + 6 * 3_600_000).toISOString() };

async function guardAiRoutes(context: BrowserContext) {
  await context.route(
    (url) => url.pathname.startsWith("/api/ai/"),
    (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const json = (status: number, body: unknown) =>
        route.fulfill({ status, contentType: "application/json; charset=utf-8", body: JSON.stringify(body) });
      if (request.method() === "GET") {
        if (path === "/api/ai/chat") return json(200, { threadId: null, threads: [], messages: [] });
        if (path === "/api/ai/usage") return json(200, { usage: GUARD_USAGE });
        if (path === "/api/ai/memory") return json(200, { memory: { content: "", version: 1, sections: [], enabled: true } });
      }
      return json(503, { error: "audit_guard" });
    },
  );
}

export async function openAssistant(
  browser: Browser,
  vp: Viewport,
  theme: Theme,
  mocks: MockOptions = {},
  label = "asistan",
): Promise<{ context: BrowserContext; page: Page; shield: WriteShield }> {
  const touch = vp.width < 1024;
  const { context, shield } = await newLiveContext(browser, {
    viewport: { width: vp.width, height: vp.height },
    isMobile: vp.mobile,
    hasTouch: touch,
    deviceScaleFactor: vp.mobile ? 3 : vp.width < 1024 ? 2 : 1,
    locale: "tr-TR",
    timezoneId: "Europe/Istanbul",
    reducedMotion: "reduce",
    label,
  });

  const appearance = theme === "dark" ? "Karanlık" : "Aydınlık";
  await context.addInitScript((mode) => {
    try {
      const current = JSON.parse(localStorage.getItem("lumimate:settings") || "{}") || {};
      localStorage.setItem("lumimate:settings", JSON.stringify({ ...current, appearanceMode: mode }));
    } catch {
      // Depolama kapalıysa varsayılan tema.
    }
  }, appearance);

  if (mocks.streamChat) {
    await context.addInitScript(() => {
      const w = window as unknown as Record<string, unknown>;
      const state: { controller: ReadableStreamDefaultController<Uint8Array> | null; requests: number } = {
        controller: null,
        requests: 0,
      };
      w.__lmChat = state;
      const original = window.fetch.bind(window);
      window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input instanceof Request ? input.url : String(input);
        const method = (init?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
        if (method === "POST" && new URL(url, location.href).pathname === "/api/ai/chat") {
          state.requests += 1;
          const stream = new ReadableStream<Uint8Array>({
            start(controller) {
              state.controller = controller;
            },
          });
          init?.signal?.addEventListener("abort", () => {
            try {
              state.controller?.error(new DOMException("Aborted", "AbortError"));
            } catch {
              // Zaten kapandı.
            }
          });
          return new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } });
        }
        return original(input, init);
      };
      w.__lmPush = (event: string, data: unknown) => {
        state.controller?.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };
      w.__lmEnd = () => state.controller?.close();
    });
  }

  // Önce kayıtlı yol en son eşleşir: koruma en başta, özel sahteler (geçmiş, hak) onun üstünde.
  if (mocks.aiGuard) await guardAiRoutes(context);

  if (mocks.history) {
    const history = mocks.history;
    await context.route(
      (url) => url.pathname === "/api/ai/chat",
      async (route: Route) => {
        const request = route.request();
        if (request.method() !== "GET") return route.fallback();
        const answer = history(new URL(request.url()));
        if (!answer) return route.fallback();
        if (answer.delayMs) await new Promise((resolve) => setTimeout(resolve, answer.delayMs));
        return route.fulfill({
          status: answer.status ?? 200,
          contentType: "application/json; charset=utf-8",
          body: JSON.stringify(answer.body),
        });
      },
    );
  }

  if (mocks.usage) {
    const usage = mocks.usage;
    await context.route(
      (url) => url.pathname === "/api/ai/usage",
      (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ usage }) }),
    );
  }

  const page = await context.newPage();
  return { context, page, shield };
}

export async function gotoAssistant(page: Page, { settle = 1200 }: { settle?: number } = {}) {
  await page.goto("/dashboard/companion", { waitUntil: "domcontentloaded" });
  if (new URL(page.url()).pathname !== "/dashboard/companion") throw new Error(`Yönlendirildi: ${page.url()}`);
  await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
  // Geçmiş okunsun (iskelet kalksın).
  await page
    .waitForFunction(() => !document.querySelector('[aria-label="Mesajlar"][aria-busy="true"]'), undefined, { timeout: 15_000 })
    .catch(() => undefined);
  await page.waitForTimeout(settle);
}

export function shotName(surface: string, vp: Viewport, theme: Theme, suffix = "") {
  return `${surface}__${vp.name}__${theme}${suffix ? `__${suffix}` : ""}`;
}

export async function shoot(page: Page, name: string, { fullPage = false }: { fullPage?: boolean } = {}) {
  mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: join(SHOT_DIR, `${name}.png`), fullPage, animations: "disabled", caret: "initial" });
}

/** Tarayıcıda ölçüm: yatay taşma, küçük/yakın dokunma hedefleri (gerçek vuruş alanı), kesilen metin, sabit katman örtmesi. */
export async function measure(page: Page, name: string, extra: Record<string, unknown> = {}) {
  const data = await page.evaluate(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const doc = document.documentElement;
    const round = (n: number) => Math.round(n * 10) / 10;
    const visible = (el: Element) => {
      const style = getComputedStyle(el);
      if (style.visibility === "hidden" || style.display === "none" || Number(style.opacity) === 0) return false;
      if (el.closest("[inert]") || el.closest('[aria-hidden="true"]')) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw;
    };
    const label = (el: Element) =>
      (
        el.getAttribute("aria-label") ||
        (el as HTMLElement).innerText ||
        el.getAttribute("placeholder") ||
        el.getAttribute("title") ||
        el.tagName
      )
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 50);

    // Gerçek vuruş alanı: merkezden dışa doğru elementFromPoint ile (pseudo-element vuruş alanı dahil, örtülme hariç).
    const hits = (el: Element) => {
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const owns = (x: number, y: number) => {
        if (x < 0 || y < 0 || x >= vw || y >= vh) return false;
        const target = document.elementFromPoint(x, y);
        return Boolean(target && (target === el || el.contains(target)));
      };
      if (!owns(cx, cy)) return { w: 0, h: 0, occluded: true };
      let up = 0;
      while (up < 40 && owns(cx, cy - up - 1)) up++;
      let down = 0;
      while (down < 40 && owns(cx, cy + down + 1)) down++;
      let left = 0;
      while (left < 40 && owns(cx - left - 1, cy)) left++;
      let right = 0;
      while (right < 40 && owns(cx + right + 1, cy)) right++;
      return { w: left + right + 1, h: up + down + 1, occluded: false };
    };

    const interactive = [
      ...document.querySelectorAll(
        'a[href], button, input:not([type="hidden"]), textarea, select, [role="button"], [role="link"], summary',
      ),
    ].filter(visible);

    const targets = interactive.map((el) => {
      const r = el.getBoundingClientRect();
      const hit = hits(el);
      return {
        el,
        name: label(el),
        x: round(r.left),
        y: round(r.top),
        w: round(r.width),
        h: round(r.height),
        hitW: hit.w,
        hitH: hit.h,
        occluded: hit.occluded,
        disabled: (el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true",
      };
    });

    // Ölçüm çıktısı: DOM öğesi (serileşmez) dışındaki alanlar.
    const plain = (t: (typeof targets)[number]) => ({
      name: t.name,
      x: t.x,
      y: t.y,
      w: t.w,
      h: t.h,
      hitW: t.hitW,
      hitH: t.hitH,
      occluded: t.occluded,
      disabled: t.disabled,
    });
    const smallTargets = targets.filter((t) => !t.occluded && (t.hitW < 44 || t.hitH < 44)).map(plain);
    const occludedTargets = targets.filter((t) => t.occluded).map(plain);

    // Birbirine çok yakın (<8 px) ve iç içe olmayan tıklanabilirler.
    const close: { a: string; b: string; gap: number }[] = [];
    for (let i = 0; i < targets.length; i++) {
      for (let j = i + 1; j < targets.length; j++) {
        const a = targets[i];
        const b = targets[j];
        if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
        const ra = a.el.getBoundingClientRect();
        const rb = b.el.getBoundingClientRect();
        const hOverlap = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
        const vOverlap = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
        let gap: number | null = null;
        if (vOverlap > 4) gap = Math.max(ra.left, rb.left) - Math.min(ra.right, rb.right);
        else if (hOverlap > 4) gap = Math.max(ra.top, rb.top) - Math.min(ra.bottom, rb.bottom);
        if (gap !== null && gap < 8) close.push({ a: a.name, b: b.name, gap: round(gap) });
      }
    }

    // Kesilen metin: ellipsis/line-clamp olup taşan, ya da kapsayıcısından taşan metin.
    const truncated: { text: string; sw: number; cw: number; sh: number; ch: number; how: string }[] = [];
    for (const el of document.querySelectorAll("body *")) {
      if (!visible(el)) continue;
      const html = el as HTMLElement;
      if (!html.innerText || html.children.length > 3) continue;
      const style = getComputedStyle(el);
      const clamp = style.webkitLineClamp && style.webkitLineClamp !== "none";
      const ellipsis = style.textOverflow === "ellipsis";
      if (!clamp && !ellipsis) continue;
      if (html.scrollWidth > html.clientWidth + 1 || html.scrollHeight > html.clientHeight + 1) {
        truncated.push({
          text: html.innerText.replace(/\s+/g, " ").slice(0, 70),
          sw: html.scrollWidth,
          cw: html.clientWidth,
          sh: html.scrollHeight,
          ch: html.clientHeight,
          how: clamp ? `clamp${style.webkitLineClamp}` : "ellipsis",
        });
      }
    }

    // Viewport dışına taşan görünür öğeler (yatay).
    const outside: { tag: string; text: string; left: number; right: number }[] = [];
    for (const el of document.querySelectorAll("main *, [role=dialog] *, form *")) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.right > vw + 1 || r.left < -1) {
        const style = getComputedStyle(el);
        if (style.visibility === "hidden" || style.display === "none") continue;
        if (el.closest("[inert]") || el.closest(".sr-only") || el.classList.contains("sr-only")) continue;
        outside.push({ tag: el.tagName, text: label(el), left: round(r.left), right: round(r.right) });
        if (outside.length > 12) break;
      }
    }

    // Sabit katmanlar: yazma alanı, alt nav, yapışık başlık.
    const rectOf = (sel: string) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { top: round(r.top), bottom: round(r.bottom), left: round(r.left), right: round(r.right), h: round(r.height), w: round(r.width) };
    };
    const composer = rectOf('form[aria-label="Lumi\'ye mesaj"]');
    const nav = rectOf('nav[aria-label="Ana menü"]');
    const log = document.querySelector('[aria-label="Mesajlar"]');
    const list = log?.querySelector(":scope > div > div");
    const rows = list ? [...list.children].filter((c) => (c as HTMLElement).offsetHeight > 0) : [];
    const rowGaps: number[] = [];
    for (let i = 1; i < rows.length; i++) {
      rowGaps.push(round(rows[i].getBoundingClientRect().top - rows[i - 1].getBoundingClientRect().bottom));
    }
    const lastRow = rows.at(-1)?.getBoundingClientRect();
    const usage = document.querySelector('main p[id] .sr-only')?.parentElement?.getBoundingClientRect();
    const sheet = document.querySelector('.lm-sheet[data-state="open"]') as HTMLElement | null;
    const sheetRect = sheet?.getBoundingClientRect();

    const fonts: Record<string, string> = {};
    const sample = (key: string, sel: string) => {
      const el = document.querySelector(sel);
      if (!el) return;
      const s = getComputedStyle(el);
      fonts[key] = `${s.fontSize}/${s.lineHeight} w${s.fontWeight}`;
    };
    sample("lumiBubble", '[aria-label="Mesajlar"] .whitespace-pre-wrap');
    sample("userBubble", '[aria-label="Mesajlar"] p.bg-\\[var\\(--pri\\)\\]');
    sample("composer", 'form[aria-label="Lumi\'ye mesaj"] textarea');
    sample("h1", "main h1");

    return {
      vw,
      vh,
      scrollY: Math.round(window.scrollY),
      docScrollWidth: doc.scrollWidth,
      docClientWidth: doc.clientWidth,
      horizontalOverflow: doc.scrollWidth > doc.clientWidth,
      docScrollHeight: doc.scrollHeight,
      composer,
      nav,
      lastRowBottom: lastRow ? round(lastRow.bottom) : null,
      lastRowToComposer: lastRow && composer ? round(composer.top - lastRow.bottom) : null,
      usageBottom: usage ? round(usage.bottom) : null,
      usageToComposer: usage && composer ? round(composer.top - usage.bottom) : null,
      rowGaps,
      sheet: sheetRect
        ? {
            top: round(sheetRect.top),
            bottom: round(sheetRect.bottom),
            h: round(sheetRect.height),
            scrollH: sheet!.scrollHeight,
            clientH: sheet!.clientHeight,
            overflowY: getComputedStyle(sheet!).overflowY,
          }
        : null,
      fonts,
      smallTargets,
      occludedTargets,
      closeTargets: close,
      truncated,
      outside,
    };
  });

  mkdirSync(MEASURE_DIR, { recursive: true });
  writeFileSync(join(MEASURE_DIR, `${name}.json`), JSON.stringify({ name, ...extra, ...data }, null, 2));
  return data;
}

/** Ekran görüntüsü + ölçüm. */
export async function capture(page: Page, name: string, opts: { fullPage?: boolean; extra?: Record<string, unknown> } = {}) {
  await shoot(page, name, { fullPage: false });
  const data = await measure(page, name, opts.extra);
  if (opts.fullPage) await shoot(page, `${name}__tam`, { fullPage: true });
  return data;
}
