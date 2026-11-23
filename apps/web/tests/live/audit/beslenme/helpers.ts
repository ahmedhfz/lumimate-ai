// Beslenme UI denetimi yardımcıları: kendi context'i (genişlik, tema), ekran görüntüsü ve tarayıcıda ölçüm.
// Yalnız okuma: tema localStorage'a yazılır (sunucuya değil); yazmalar ortak kalkanda yutulur.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Browser, Locator, Page } from "@playwright/test";
import { newLiveContext } from "../../fixtures.ts";
import { repoRoot } from "../../paths.ts";

export const SHOTS = join(repoRoot(), ".claude", "arastirma", "ui-denetim", "shots", "beslenme");
export const MEASURE_DIR = join(SHOTS, "_olcum");
mkdirSync(MEASURE_DIR, { recursive: true });

export type Viewport = { name: string; width: number; height: number; mobile: boolean };
export type Theme = "acik" | "koyu";

export const VIEWPORTS: Record<string, Viewport> = {
  m360: { name: "360", width: 360, height: 800, mobile: true },
  m393: { name: "393", width: 393, height: 873, mobile: true },
  m412: { name: "412", width: 412, height: 915, mobile: true },
  t768: { name: "768", width: 768, height: 1024, mobile: false },
  d1280: { name: "1280", width: 1280, height: 800, mobile: false },
};

export async function openPage(browser: Browser, vp: Viewport, theme: Theme, label: string) {
  const { context, shield } = await newLiveContext(browser, {
    viewport: { width: vp.width, height: vp.height },
    isMobile: vp.mobile,
    hasTouch: vp.mobile || vp.width <= 1024,
    deviceScaleFactor: vp.mobile ? 3 : 1,
    locale: "tr-TR",
    timezoneId: "Europe/Istanbul",
    reducedMotion: "reduce",
    label: `beslenme ${label} ${vp.name} ${theme}`,
  });
  await context.addInitScript((mode: string) => {
    try {
      const raw = window.localStorage.getItem("lumimate:settings");
      const stored = raw ? JSON.parse(raw) : {};
      stored.appearanceMode = mode;
      window.localStorage.setItem("lumimate:settings", JSON.stringify(stored));
    } catch {
      // yok say
    }
  }, theme === "koyu" ? "Karanlık" : "Aydınlık");
  const page = await context.newPage();
  // Takılan bir okuma bütün adımları sonsuza dek bekletmesin.
  page.setDefaultTimeout(25_000);
  return { context, shield, page };
}

export function shotPath(surface: string, vp: Viewport, theme: Theme, suffix = "") {
  return join(SHOTS, `${surface}__${vp.name}__${theme}${suffix}.png`);
}

export async function shoot(page: Page, surface: string, vp: Viewport, theme: Theme, opts: { full?: boolean; suffix?: string; locator?: Locator } = {}) {
  const path = shotPath(surface, vp, theme, opts.suffix ?? (opts.full ? "__tam" : ""));
  if (opts.locator) await opts.locator.screenshot({ path, scale: "css", animations: "disabled" });
  else await page.screenshot({ path, fullPage: Boolean(opts.full), scale: "css", animations: "disabled" });
  return path;
}

/** Beslenme sayfasının yüklenmesini bekler (iskelet kalkar, ağ durulur). */
export async function waitNutritionReady(page: Page) {
  await page.locator("#nutrition-title").waitFor({ state: "visible", timeout: 30_000 });
  await page
    .locator('[aria-label="Beslenme verileri yükleniyor"]')
    .waitFor({ state: "detached", timeout: 30_000 })
    .catch(() => undefined);
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);
  await page.waitForTimeout(900);
}

export async function gotoNutrition(page: Page, query = "") {
  await page.goto(`/dashboard/nutrition${query}`, { waitUntil: "domcontentloaded" });
  await waitNutritionReady(page);
}

/** Tarayıcıda ölçüm: yatay taşma, kesilen metin, küçük dokunma hedefleri, yakın hedefler, küçük yazı, sabit öğeler. */
export async function measure(page: Page, name: string, rootSelector?: string) {
  const data = await page.evaluate((rootSel) => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const root: Element = (rootSel && document.querySelector(rootSel)) || document.body;
    const r = (n: number) => Math.round(n * 10) / 10;
    const labelOf = (el: Element) =>
      (
        el.getAttribute("aria-label") ||
        (el as HTMLElement).innerText ||
        el.getAttribute("placeholder") ||
        el.getAttribute("title") ||
        el.tagName
      )
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 70);
    const visible = (el: Element) => {
      const rect = el.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return false;
      const style = getComputedStyle(el);
      if (style.visibility === "hidden" || style.display === "none" || Number(style.opacity) === 0) return false;
      if (el.closest("[inert]") || el.closest('[aria-hidden="true"]')) return false;
      return true;
    };
    const px = (v: string) => (v.endsWith("px") ? parseFloat(v) : null);
    const hitRect = (el: Element) => {
      const rect = el.getBoundingClientRect();
      let left = rect.left;
      let top = rect.top;
      let right = rect.right;
      let bottom = rect.bottom;
      for (const pseudo of ["::before", "::after"]) {
        const s = getComputedStyle(el, pseudo);
        if (!s.content || s.content === "none" || s.position !== "absolute") continue;
        const l = px(s.left);
        const t = px(s.top);
        const rr = px(s.right);
        const b = px(s.bottom);
        const w = px(s.width);
        const h = px(s.height);
        const pl = l !== null ? rect.left + l : rr !== null && w !== null ? rect.right - rr - w : rect.left;
        const pr = rr !== null ? rect.right - rr : l !== null && w !== null ? rect.left + l + w : rect.right;
        const pt = t !== null ? rect.top + t : b !== null && h !== null ? rect.bottom - b - h : rect.top;
        const pb = b !== null ? rect.bottom - b : t !== null && h !== null ? rect.top + t + h : rect.bottom;
        left = Math.min(left, pl);
        right = Math.max(right, pr);
        top = Math.min(top, pt);
        bottom = Math.max(bottom, pb);
      }
      return { left, top, right, bottom, width: right - left, height: bottom - top };
    };

    const doc = document.scrollingElement || document.documentElement;
    const out: Record<string, unknown> = {
      viewport: { vw, vh },
      doc: { scrollWidth: doc.scrollWidth, clientWidth: doc.clientWidth, scrollHeight: doc.scrollHeight },
      appearance: document.documentElement.getAttribute("data-appearance"),
    };

    // Yatay taşma: görünür öğe viewport dışına çıkıyor ve kırpan atası yok.
    const overflow: unknown[] = [];
    for (const el of Array.from(root.querySelectorAll("*"))) {
      if (!visible(el)) continue;
      const rect = el.getBoundingClientRect();
      if (rect.right <= vw + 1 && rect.left >= -1) continue;
      let clipped = false;
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const s = getComputedStyle(p);
        if (s.overflowX !== "visible" || s.overflow === "hidden" || s.overflow === "clip") {
          const pr = p.getBoundingClientRect();
          if (pr.right <= vw + 1 && pr.left >= -1) {
            clipped = true;
            break;
          }
        }
      }
      if (!clipped) overflow.push({ tag: el.tagName, cls: String((el as HTMLElement).className).slice(0, 60), text: labelOf(el), left: r(rect.left), right: r(rect.right) });
      if (overflow.length > 15) break;
    }
    out.overflow = overflow;

    // Kesilen metin: ellipsis/line-clamp ve içerik sığmıyor.
    const truncated: unknown[] = [];
    for (const el of Array.from(root.querySelectorAll("*"))) {
      if (!visible(el)) continue;
      const s = getComputedStyle(el);
      const ell = s.textOverflow === "ellipsis";
      const clamp = s.webkitLineClamp && s.webkitLineClamp !== "none";
      if (!ell && !clamp) continue;
      const he = el as HTMLElement;
      const cut = ell ? he.scrollWidth > he.clientWidth + 1 : he.scrollHeight > he.clientHeight + 1;
      if (cut) truncated.push({ text: (he.textContent || "").replace(/\s+/g, " ").trim().slice(0, 90), w: he.clientWidth, sw: he.scrollWidth, fs: s.fontSize });
    }
    out.truncated = truncated.slice(0, 30);

    // Dokunma hedefleri.
    const sel = 'a[href], button, [role="button"], [role="tab"], [role="radio"], [role="switch"], [role="checkbox"], [role="option"], input:not([type="hidden"]), textarea, select, summary';
    const targets = Array.from(root.querySelectorAll(sel)).filter((el) => visible(el) && !(el as HTMLButtonElement).disabled && el.getAttribute("tabindex") !== "-1");
    const hits = targets.map((el) => {
      const rect = el.getBoundingClientRect();
      const hit = hitRect(el);
      return { el, label: labelOf(el), w: r(rect.width), h: r(rect.height), hw: r(hit.width), hh: r(hit.height), hit, top: r(rect.top), left: r(rect.left) };
    });
    out.targetCount = hits.length;
    out.smallTargets = hits
      .filter((t) => (t.hw < 44 || t.hh < 44) && t.hit.bottom > 0 && t.hit.top < Math.max(vh, doc.scrollHeight))
      .map((t) => ({ label: t.label, w: t.w, h: t.h, hw: t.hw, hh: t.hh, top: t.top, left: t.left }))
      .slice(0, 40);
    const close: unknown[] = [];
    for (let i = 0; i < hits.length; i += 1) {
      for (let j = i + 1; j < hits.length; j += 1) {
        const a = hits[i].hit;
        const b = hits[j].hit;
        if (hits[i].el.contains(hits[j].el) || hits[j].el.contains(hits[i].el)) continue;
        const dx = Math.max(0, Math.max(a.left, b.left) - Math.min(a.right, b.right));
        const dy = Math.max(0, Math.max(a.top, b.top) - Math.min(a.bottom, b.bottom));
        const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        const overlap = overlapX > 0 && overlapY > 0;
        const gap = Math.max(dx, dy);
        if (overlap || gap < 8) {
          // Yalnız görsel kutuları da birbirine yakın olanlar (vuruş alanı genişletmesi örtüşmesi tek başına sorun değil).
          const ra = hits[i].el.getBoundingClientRect();
          const rb = hits[j].el.getBoundingClientRect();
          const vdx = Math.max(0, Math.max(ra.left, rb.left) - Math.min(ra.right, rb.right));
          const vdy = Math.max(0, Math.max(ra.top, rb.top) - Math.min(ra.bottom, rb.bottom));
          close.push({ a: hits[i].label, b: hits[j].label, hitGap: overlap ? -1 : r(gap), visualGap: r(Math.max(vdx, vdy)) });
        }
      }
      if (close.length > 40) break;
    }
    out.closeTargets = close;

    // Küçük yazı (<12 px) ve satır yüksekliği.
    const small = new Map<string, unknown>();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = (node.textContent || "").trim();
      if (!text) continue;
      const el = node.parentElement;
      if (!el || !visible(el)) continue;
      const s = getComputedStyle(el);
      const fs = parseFloat(s.fontSize);
      if (fs < 12) {
        const key = `${fs}|${text.slice(0, 30)}`;
        if (!small.has(key)) small.set(key, { fs, lh: s.lineHeight, text: text.slice(0, 50) });
      }
    }
    out.smallText = Array.from(small.values()).slice(0, 30);

    // Sabit/yapışkan öğeler.
    const fixed: unknown[] = [];
    for (const el of Array.from(document.body.querySelectorAll("*"))) {
      const s = getComputedStyle(el);
      if (s.position !== "fixed" && s.position !== "sticky") continue;
      if (!visible(el)) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 30 || rect.height < 20) continue;
      fixed.push({ tag: el.tagName, aria: el.getAttribute("aria-label"), role: el.getAttribute("role"), pos: s.position, top: r(rect.top), bottom: r(rect.bottom), left: r(rect.left), right: r(rect.right) });
    }
    out.fixed = fixed.slice(0, 15);
    return out;
  }, rootSelector ?? null);
  writeFileSync(join(MEASURE_DIR, `${name}.json`), JSON.stringify(data, null, 2));
  return data;
}

/** Açık panelin (en üstteki role=dialog) ölçüsü: sığıyor mu, içi kayıyor mu, kapat görünür mü. */
export async function measureSheet(page: Page, name: string) {
  const data = await page.evaluate(() => {
    const dialogs = Array.from(document.querySelectorAll('[role="dialog"]')).filter((d) => {
      const rect = d.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && !d.closest("[inert]");
    });
    const d = dialogs.at(-1) as HTMLElement | undefined;
    if (!d) return { found: false };
    const rect = d.getBoundingClientRect();
    const s = getComputedStyle(d);
    const close = d.querySelector('[aria-label="Kapat"], [aria-label="Kameradan çık"]');
    const cr = close?.getBoundingClientRect();
    // İç kaydırıcı: panelin kendisi ya da kayan ilk çocuk.
    const scrollers = [d, ...Array.from(d.querySelectorAll("*"))].filter((el) => {
      const st = getComputedStyle(el);
      return (st.overflowY === "auto" || st.overflowY === "scroll") && (el as HTMLElement).scrollHeight > (el as HTMLElement).clientHeight + 1;
    });
    return {
      found: true,
      label: d.getAttribute("aria-label") || d.querySelector("h2")?.textContent,
      rect: { top: Math.round(rect.top), bottom: Math.round(rect.bottom), left: Math.round(rect.left), right: Math.round(rect.right), height: Math.round(rect.height) },
      vh: window.innerHeight,
      vw: window.innerWidth,
      padding: s.padding,
      overflowY: s.overflowY,
      scrollHeight: d.scrollHeight,
      clientHeight: d.clientHeight,
      scrollers: scrollers.map((el) => ({ tag: el.tagName, cls: String((el as HTMLElement).className).slice(0, 50), sh: (el as HTMLElement).scrollHeight, ch: (el as HTMLElement).clientHeight })),
      close: cr ? { top: Math.round(cr.top), bottom: Math.round(cr.bottom), w: Math.round(cr.width), h: Math.round(cr.height) } : null,
    };
  });
  writeFileSync(join(MEASURE_DIR, `${name}__sheet.json`), JSON.stringify(data, null, 2));
  return data;
}

/** Tanıtım katmanı (IntroHost) açıksa görüntüsünü alır ve yazmayan yolla kapatır ("Şimdilik geç" / Esc). */
export async function dismissIntroIfAny(page: Page, vp: Viewport, theme: Theme) {
  const intro = page.locator('[role="dialog"][aria-modal="true"]').filter({ hasNot: page.locator(".lm-sheet-handle") });
  if (!(await intro.first().isVisible().catch(() => false))) return false;
  await shoot(page, "tanitim-katmani", vp, theme);
  const skip = intro.getByRole("button", { name: /Şimdilik geç|Kapat|Sonra/i }).first();
  if (await skip.isVisible().catch(() => false)) await skip.click();
  else await page.keyboard.press("Escape");
  await page.waitForTimeout(600);
  return true;
}
