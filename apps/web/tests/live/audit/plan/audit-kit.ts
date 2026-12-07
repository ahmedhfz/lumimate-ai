// Plan ekranı UI denetimi için yardımcılar: viewport matrisi, tema, ekran görüntüsü ve tarayıcıda ölçüm.
// Yalnız okuma yapar; veri yazan hiçbir şey çağırmaz (yazmalar fixtures.ts'teki kalkandan geçer).

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Browser, BrowserContextOptions, Page } from "@playwright/test";
import { repoRoot } from "../../paths.ts";
import { newLiveContext } from "../../fixtures.ts";

export const SHOTS_DIR = join(repoRoot(), ".claude", "arastirma", "ui-denetim", "shots", "plan");
// Ölçüm ve ham okuma cevapları (görev adları içerir): gitignore'daki test-results altında, repo içeriğine girmez.
export const DATA_DIR = join(repoRoot(), "test-results", "live-plan", "olcum");

export type ViewportSpec = { id: string; width: number; height: number; phone: boolean; touch: boolean; dpr: number };

export const VIEWPORTS: Record<string, ViewportSpec> = {
  "360": { id: "360", width: 360, height: 800, phone: true, touch: true, dpr: 3 },
  "393": { id: "393", width: 393, height: 873, phone: true, touch: true, dpr: 3 },
  "412": { id: "412", width: 412, height: 915, phone: true, touch: true, dpr: 3 },
  "768": { id: "768", width: 768, height: 1024, phone: false, touch: true, dpr: 2 },
  "1280": { id: "1280", width: 1280, height: 800, phone: false, touch: false, dpr: 1 },
};

export type Theme = "acik" | "koyu";

export function contextOptions(vp: ViewportSpec): BrowserContextOptions {
  return {
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: vp.dpr,
    isMobile: vp.phone,
    hasTouch: vp.touch,
    locale: "tr-TR",
    timezoneId: "Europe/Istanbul",
    reducedMotion: "reduce",
  };
}

export async function openContext(browser: Browser, vp: ViewportSpec, theme: Theme, label: string) {
  const { context, shield } = await newLiveContext(browser, { ...contextOptions(vp), label });
  const appearanceMode = theme === "koyu" ? "Karanlık" : "Aydınlık";
  await context.addInitScript((mode) => {
    try {
      const raw = localStorage.getItem("lumimate:settings");
      const current = raw ? JSON.parse(raw) : {};
      if (current.appearanceMode !== mode) {
        localStorage.setItem("lumimate:settings", JSON.stringify({ ...current, appearanceMode: mode }));
      }
    } catch {
      /* yerel depolama yoksa tema sistemde kalır */
    }
  }, appearanceMode);
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  page.setDefaultNavigationTimeout(60_000);
  return { context, shield, page };
}

export async function settle(page: Page, ms = 600) {
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);
  await page.waitForTimeout(ms);
}

export function shotName(surface: string, vp: ViewportSpec, theme: Theme, suffix = "") {
  return `${surface}${suffix ? `-${suffix}` : ""}__${vp.id}__${theme}.png`;
}

export async function shot(page: Page, surface: string, vp: ViewportSpec, theme: Theme, opts: { full?: boolean; suffix?: string } = {}) {
  mkdirSync(SHOTS_DIR, { recursive: true });
  const file = join(SHOTS_DIR, shotName(surface, vp, theme, opts.suffix));
  await page.screenshot({ path: file, fullPage: Boolean(opts.full), scale: "css", animations: "disabled", caret: "hide" });
  return file;
}

export function saveData(name: string, data: unknown) {
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(join(DATA_DIR, name), JSON.stringify(data, null, 2));
}

/**
 * Görünür etkileşimli öğeleri ve metinleri ölçer:
 * - yatay taşma (document), viewport dışına taşan öğeler
 * - etkin dokunma alanı (elementFromPoint ile merkezden dışa tarama; ::after uzatmaları dahil) < 44
 * - birbirine < 8 px yakın ayrı hedefler (görsel kutular)
 * - kırpılan metin (ellipsis / line-clamp / overflow hidden) ve < 12 px yazı
 * `root` verilirse yalnız onun içi ölçülür (ör. açık panel).
 */
export async function measure(page: Page, rootSelector?: string) {
  return page.evaluate(async (rootSel) => {
    const root: Element = (rootSel ? document.querySelector(rootSel) : document.body) ?? document.body;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const doc = document.documentElement;

    const isVisible = (el: Element) => {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return false;
      const cs = getComputedStyle(el);
      if (cs.visibility === "hidden" || cs.display === "none" || Number(cs.opacity) === 0) return false;
      if (el.closest("[aria-hidden='true'], [inert]")) return false;
      return true;
    };

    const nameOf = (el: Element | null) => {
      if (!el) return "(yok)";
      const aria = el.getAttribute("aria-label");
      const text = (el.textContent || "").replace(/\s+/g, " ").trim();
      const tag = el.tagName.toLowerCase();
      const role = el.getAttribute("role");
      return `${tag}${role ? `[${role}]` : ""} "${(aria || text).slice(0, 60)}"`;
    };

    const interactiveSel =
      "button, a[href], [role='button'], [role='radio'], [role='tab'], [role='switch'], [role='checkbox'], [role='option'], input:not([type='hidden']), select, textarea, summary";
    const all = Array.from(root.querySelectorAll(interactiveSel)).filter(isVisible);
    // input'u saran label varsa hedef label'dır (saydam input'lu seçiciler).
    const targets = all
      .map((el) => (el.tagName === "INPUT" && el.closest("label") ? (el.closest("label") as Element) : el))
      .filter((el, index, arr) => arr.indexOf(el) === index)
      // Etkileşimli bir öğenin içindeki etkileşimli öğe (ör. düğme içinde span[role]) ayrı sayılmaz.
      .filter((el) => !(el.parentElement && el.parentElement.closest(interactiveSel) && el.tagName !== "INPUT"));

    const owns = (target: Element, hit: Element | null) => {
      if (!hit) return false;
      if (target === hit || target.contains(hit)) return true;
      // label içindeki saydam input
      if (hit.tagName === "INPUT" && hit.closest("label") === target) return true;
      return false;
    };

    const small: Array<Record<string, unknown>> = [];
    const offscreen: Array<Record<string, unknown>> = [];
    const rects: Array<{ el: Element; r: DOMRect; name: string }> = [];

    for (const el of targets) {
      const r = el.getBoundingClientRect();
      const name = nameOf(el);
      rects.push({ el, r, name });
      if (r.right > vw + 1 || r.left < -1) offscreen.push({ name, left: Math.round(r.left), right: Math.round(r.right), vw });

      // Etkin vuruş alanı yalnız ekranda (kaydırma kabının içinde) tamamen görünen öğelerde ölçülür.
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      if (r.top < 0 || r.left < 0 || r.bottom > vh || r.right > vw) continue;
      let clippedByScroller = false;
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const pcs = getComputedStyle(p);
        if (pcs.overflowY !== "visible" || pcs.overflowX !== "visible") {
          const pr = p.getBoundingClientRect();
          if (r.top < pr.top - 1 || r.bottom > pr.bottom + 1 || r.left < pr.left - 1 || r.right > pr.right + 1) clippedByScroller = true;
        }
      }
      if (clippedByScroller) continue;
      if (!owns(el, document.elementFromPoint(cx, cy))) {
        small.push({ name, note: "merkez başka öğede (kapalı/örtülü)", w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.left), y: Math.round(r.top), coveredBy: nameOf(document.elementFromPoint(cx, cy)) });
        continue;
      }
      const scan = (dx: number, dy: number) => {
        let d = 0;
        for (let step = 1; step <= 60; step += 1) {
          const x = cx + dx * step;
          const y = cy + dy * step;
          if (x < 0 || y < 0 || x >= vw || y >= vh) break;
          if (!owns(el, document.elementFromPoint(x, y))) break;
          d = step;
        }
        return d;
      };
      const hitW = scan(-1, 0) + scan(1, 0) + 1;
      const hitH = scan(0, -1) + scan(0, 1) + 1;
      if (hitW < 44 || hitH < 44) {
        small.push({ name, visW: Math.round(r.width), visH: Math.round(r.height), hitW, hitH, x: Math.round(r.left), y: Math.round(r.top) });
      }
    }

    const close: Array<Record<string, unknown>> = [];
    for (let i = 0; i < rects.length; i += 1) {
      for (let j = i + 1; j < rects.length; j += 1) {
        const a = rects[i];
        const b = rects[j];
        if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
        const gapX = Math.max(0, Math.max(a.r.left, b.r.left) - Math.min(a.r.right, b.r.right));
        const gapY = Math.max(0, Math.max(a.r.top, b.r.top) - Math.min(a.r.bottom, b.r.bottom));
        const overlapX = gapX === 0;
        const overlapY = gapY === 0;
        if (overlapX && overlapY) {
          close.push({ a: a.name, b: b.name, gap: "çakışıyor" });
        } else if ((overlapY && gapX < 8) || (overlapX && gapY < 8)) {
          close.push({ a: a.name, b: b.name, gap: Math.round((overlapY ? gapX : gapY) * 10) / 10 });
        }
      }
    }

    // Kırpılan metin ve küçük yazı.
    const clipped: Array<Record<string, unknown>> = [];
    const tinyText: Array<Record<string, unknown>> = [];
    const textEls = Array.from(root.querySelectorAll("*")).filter((el) => {
      if (!isVisible(el)) return false;
      return Array.from(el.childNodes).some((node) => node.nodeType === 3 && (node.textContent || "").trim().length > 0);
    });
    for (const el of textEls) {
      // Ekran okuyucu metni (sr-only, 1×1 px) kırpma sayılmaz.
      if ((el as HTMLElement).clientWidth <= 1 || (el as HTMLElement).clientHeight <= 1) continue;
      const cs = getComputedStyle(el);
      const fs = Number.parseFloat(cs.fontSize);
      const txt = (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 50);
      if (fs < 12) tinyText.push({ text: txt, fontSize: fs });
      const he = el as HTMLElement;
      const clipsX = cs.overflowX !== "visible" || cs.textOverflow === "ellipsis";
      const clamp = cs.webkitLineClamp && cs.webkitLineClamp !== "none";
      if (clipsX && he.scrollWidth > he.clientWidth + 1) {
        clipped.push({ text: txt, kind: cs.textOverflow === "ellipsis" ? "ellipsis" : "yatay kırpma", client: he.clientWidth, scroll: he.scrollWidth });
      }
      if ((clamp || cs.overflowY === "hidden") && he.scrollHeight > he.clientHeight + 1 && cs.display !== "flex") {
        clipped.push({ text: txt, kind: clamp ? `line-clamp ${cs.webkitLineClamp}` : "dikey kırpma", client: he.clientHeight, scroll: he.scrollHeight });
      }
      const r = el.getBoundingClientRect();
      if (r.right > vw + 1 || r.left < -1) offscreen.push({ name: `metin "${txt}"`, left: Math.round(r.left), right: Math.round(r.right), vw });
    }

    // Sabit/yapışkan kabuk öğeleri.
    const fixed = Array.from(document.querySelectorAll("body *"))
      .filter((el) => {
        const p = getComputedStyle(el).position;
        return (p === "fixed" || p === "sticky") && isVisible(el);
      })
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { name: nameOf(el).slice(0, 50), cls: (el.className?.toString?.() || "").slice(0, 60), top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), z: getComputedStyle(el).zIndex };
      })
      .filter((item) => item.bottom - item.top > 8);

    return {
      viewport: { vw, vh },
      doc: { scrollWidth: doc.scrollWidth, clientWidth: doc.clientWidth, scrollHeight: doc.scrollHeight, bodyScrollWidth: document.body.scrollWidth },
      targetsCount: targets.length,
      small,
      close,
      clipped,
      tinyText: tinyText.slice(0, 30),
      offscreen,
      fixed,
    };
  }, rootSelector ?? null);
}

/** Seçici için kutu ve hesaplanmış stil özetleri. */
export async function boxes(page: Page, selector: string, props: string[] = []) {
  return page.$$eval(
    selector,
    (els, cssProps) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        const style: Record<string, string> = {};
        for (const p of cssProps) style[p] = cs.getPropertyValue(p);
        return {
          text: (el.getAttribute("aria-label") || el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 60),
          x: Math.round(r.left * 10) / 10,
          y: Math.round(r.top * 10) / 10,
          w: Math.round(r.width * 10) / 10,
          h: Math.round(r.height * 10) / 10,
          ...style,
        };
      }),
    props,
  );
}
