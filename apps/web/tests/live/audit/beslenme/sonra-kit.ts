// "Sonra" doğrulamasının ortak araçları (50-sonra, 51-sonra-kamera): çıktı klasörü, görüntü, ölçüm ve kaydırma.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { repoRoot } from "../../paths.ts";
import type { Theme, Viewport } from "./helpers.ts";

export const OUT = join(repoRoot(), ".claude", "arastirma", "ui-denetim", "sonra", "beslenme");
export const OUT_MEASURE = join(OUT, "_olcum");
mkdirSync(OUT_MEASURE, { recursive: true });

export type Ctx = { page: Page; vp: Viewport; theme: Theme; today: string };

export function file(surface: string, vp: Viewport, theme: Theme, suffix = "") {
  return join(OUT, `${surface}__${vp.name}__${theme}${suffix}.png`);
}

// Next geliştirme rozeti ("N Issues") sol altta düzenin üstüne biner: görüntüde gizlenir (hatalar ayrıca kaydedilir).
export const HIDE_DEV = "nextjs-portal{display:none !important}";

export async function shot(page: Page, surface: string, vp: Viewport, theme: Theme, suffix = "") {
  await page.screenshot({ path: file(surface, vp, theme, suffix), scale: "css", animations: "disabled", style: HIDE_DEV });
}

export function save(name: string, vp: Viewport, theme: Theme, data: unknown) {
  writeFileSync(join(OUT_MEASURE, `${name}__${vp.name}__${theme}.json`), JSON.stringify(data, null, 2));
}

/** En üstteki açık paneli (ya da kamera sonuç kartını) ölçer: taslak satırları, çubuk, kutu, öğün seçimi, başlık. */
export async function probe(page: Page, rootSelector?: string) {
  return page.evaluate((rootSel) => {
    const r1 = (n: number) => Math.round(n * 10) / 10;
    const dialogs = Array.from(document.querySelectorAll('[role="dialog"]')).filter((d) => {
      const rect = d.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && !d.closest("[inert]");
    });
    const root = (rootSel ? document.querySelector(rootSel) : dialogs.at(-1)) as HTMLElement | null;
    if (!root) return { found: false };
    const rr = root.getBoundingClientRect();
    // Kaydırıcı: panelde gövde (.lm-sheet-body; eski yapıda panelin kendisi), kamera kartında kartın kendisi.
    const scroller = [root, ...Array.from(root.querySelectorAll("*"))].find((el) => {
      const s = getComputedStyle(el);
      return s.overflowY === "auto" || s.overflowY === "scroll";
    }) as HTMLElement | undefined;
    const lines = (el: Element | null) => {
      if (!el) return 0;
      const range = document.createRange();
      range.selectNodeContents(el);
      return new Set(Array.from(range.getClientRects()).map((r) => Math.round(r.top))).size;
    };
    const hitAt = (x: number, y: number) => {
      const el = document.elementFromPoint(x, y);
      const control = el?.closest("button, label, input, a");
      return control ? (control.getAttribute("aria-label") || control.textContent || control.tagName).trim().slice(0, 40) : el?.tagName ?? null;
    };

    const list = root.querySelector('ul[class*="composeList"]');
    const rows = Array.from(root.querySelectorAll('li[class*="composeRow"]')).map((li) => {
      const lr = li.getBoundingClientRect();
      const text = li.querySelector(".line-clamp-3") as HTMLElement | null;
      const tr = text?.getBoundingClientRect();
      const sub = li.querySelector('[class*="composeSub"]') ?? li.querySelector('[class*="composeMain"] > p.text-lm-caption');
      const alt = li.querySelector('button[aria-label$="Başka bir eşleşme seç"]') as HTMLElement | null;
      const ar = alt?.getBoundingClientRect();
      const grams = li.querySelector('[class*="composeGrams"]') as HTMLElement | null;
      const gr = grams?.getBoundingClientRect();
      const remove = li.querySelector("button[data-remove]") as HTMLElement | null;
      const rmr = remove?.getBoundingClientRect();
      return {
        name: (text?.textContent || "").trim().slice(0, 48),
        nameW: tr ? r1(tr.width) : null,
        nameLines: lines(text),
        nameCut: text ? text.scrollHeight > text.clientHeight + 1 : null,
        sub: (sub?.textContent || "").trim(),
        subLines: lines(sub),
        rowH: r1(lr.height),
        altH: ar ? r1(ar.height) : null,
        // Ad düğmesinin 10 px üstü/altı hangi kontrole düşüyor (vuruş alanı) ve gram kutusunun üst kenarı kimde.
        altHitAbove: ar && tr ? hitAt(tr.left + 20, tr.top - 10) : null,
        altHitBelow: ar && tr ? hitAt(tr.left + 20, tr.bottom + 10) : null,
        gramsTopHit: gr ? hitAt(gr.left + gr.width / 2, gr.top + 3) : null,
        gramsW: gr ? r1(gr.width) : null,
        removeBox: rmr ? { w: r1(rmr.width), h: r1(rmr.height), top: r1(rmr.top - lr.top) } : null,
      };
    });

    const dock = root.querySelector('[class*="draftDock"], [class*="resultDock"]') as HTMLElement | null;
    const dr = dock?.getBoundingClientRect();
    // Çubuğun görünen alt kenarı: altına eklenen aynı zeminli şerit (::after) dahil.
    const afterH = dock ? parseFloat(getComputedStyle(dock, "::after").height) || 0 : 0;
    const visualBottom = dr ? dr.bottom + afterH : 0;
    const below: string[] = [];
    if (dock && dr) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const t = (n.textContent || "").trim();
        if (!t || !n.parentElement || dock.contains(n.parentElement)) continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        for (const r of Array.from(range.getClientRects())) if (r.bottom > visualBottom + 1 && r.top < rr.bottom && r.height > 0) below.push(t.slice(0, 40));
      }
    }

    const ta = root.querySelector("textarea") as HTMLTextAreaElement | null;
    const box = ta?.closest("div.relative") as HTMLElement | null;
    const slots = Array.from(root.querySelectorAll('[role="group"][aria-label="Öğün"] button')).map((b) => {
      const br = b.getBoundingClientRect();
      let left = Infinity;
      let right = -Infinity;
      for (const child of Array.from(b.children)) {
        const cr = child.getBoundingClientRect();
        left = Math.min(left, cr.left);
        right = Math.max(right, cr.right);
      }
      return { label: (b.getAttribute("aria-label") || b.textContent || "").trim(), w: r1(br.width), padL: r1(left - br.left), padR: r1(br.right - right), fs: getComputedStyle(b.querySelector("span") as Element).fontSize };
    });
    const legends = Array.from(root.querySelectorAll("span.lm-tube-h")).map((tube) => {
      const p = tube.nextElementSibling;
      if (!p || p.tagName !== "P") return null;
      const tops = new Set(Array.from(p.children).map((c) => Math.round(c.getBoundingClientRect().top)));
      return { text: (p.textContent || "").trim(), w: r1(p.getBoundingClientRect().width), h: r1(p.getBoundingClientRect().height), rows: tops.size };
    }).filter(Boolean);
    const pick = (sel: string) => {
      const el = root.querySelector(sel) as HTMLElement | null;
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const shown = r.height > 0 && getComputedStyle(el).display !== "none";
      return { top: r1(r.top), bottom: r1(r.bottom), inView: shown && r.bottom > rr.top && r.top < rr.bottom };
    };
    const docEl = document.scrollingElement || document.documentElement;
    return {
      found: true,
      vw: window.innerWidth,
      horizontalOverflow: docEl.scrollWidth > docEl.clientWidth,
      root: { top: r1(rr.top), bottom: r1(rr.bottom), ownScrollTop: root.scrollTop },
      scroller: scroller
        ? { cls: String(scroller.className).slice(0, 30), scrollTop: scroller.scrollTop, scrollHeight: scroller.scrollHeight, clientHeight: scroller.clientHeight }
        : null,
      listW: list ? r1(list.getBoundingClientRect().width) : null,
      rows,
      dock: dr ? { top: r1(dr.top), bottom: r1(dr.bottom), stripBelow: r1(afterH), gapUnder: r1(rr.bottom - visualBottom), textBelow: [...new Set(below)].slice(0, 6) } : null,
      textarea: ta ? { w: r1(ta.getBoundingClientRect().width), h: r1(ta.getBoundingClientRect().height), placeholder: ta.placeholder, boxH: box ? r1(box.getBoundingClientRect().height) : null } : null,
      slots,
      legends,
      title: pick(".lm-sheet-title"),
      handle: pick(".lm-sheet-handle"),
      close: pick(".lm-sheet-close"),
      savedHeading: (() => {
        const h = Array.from(root.querySelectorAll("h2, h3, p, span")).find((el) => (el.textContent || "").trim() === "Kayıtlı öğünler");
        if (!h) return null;
        const r = h.getBoundingClientRect();
        return { top: r1(r.top), inView: r.bottom > rr.top && r.top < rr.bottom };
      })(),
    };
  }, rootSelector ?? null);
}

/** Panelin (ya da kartın) kaydırıcısını gerçek tekerlekle en üste/en alta kaydırır (programla scrollTop yerine). */
export async function scrollRoot(page: Page, rootSelector: string | null, where: "top" | "bottom") {
  const box = await page.evaluate((sel) => {
    const dialogs = Array.from(document.querySelectorAll('[role="dialog"]')).filter((d) => d.getBoundingClientRect().height > 0 && !d.closest("[inert]"));
    const root = (sel ? document.querySelector(sel) : dialogs.at(-1)) as HTMLElement | null;
    const scroller = root
      ? ([root, ...Array.from(root.querySelectorAll("*"))].find((el) => ["auto", "scroll"].includes(getComputedStyle(el).overflowY)) as HTMLElement | undefined)
      : undefined;
    if (!scroller) return null;
    const r = scroller.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + Math.min(r.height / 2, 200), distance: scroller.scrollHeight };
  }, rootSelector);
  if (!box) return;
  await page.mouse.move(box.x, box.y);
  const steps = Math.ceil(box.distance / 300) + 1;
  for (let i = 0; i < steps; i += 1) {
    await page.mouse.wheel(0, where === "top" ? -300 : 300);
    await page.waitForTimeout(80);
  }
  await page.waitForTimeout(600);
}

export async function dockCloseUp(page: Page, surface: string, vp: Viewport, theme: Theme) {
  const box = await page.evaluate(() => {
    const dialogs = Array.from(document.querySelectorAll('[role="dialog"]')).filter((d) => d.getBoundingClientRect().height > 0 && !d.closest("[inert]"));
    const r = (dialogs.at(-1) as HTMLElement).getBoundingClientRect();
    return { x: Math.max(0, r.left), y: Math.max(0, r.bottom - 170), width: Math.min(r.width, window.innerWidth), height: Math.min(170, r.height) };
  });
  await page.screenshot({ path: file(surface, vp, theme, "__yakin"), clip: box, scale: "device", animations: "disabled" });
}
