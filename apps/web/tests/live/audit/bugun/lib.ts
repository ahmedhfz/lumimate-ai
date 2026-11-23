// Bugün + Gün Akışı görsel denetimi için ortak yardımcılar (yalnız bu klasörün spec'leri kullanır).
// Ekran görüntüleri: <repo>/.claude/arastirma/ui-denetim/shots/bugun/<yüzey>__<genişlik>__<tema>.png
// Ölçümler (JSON): <repo>/test-results/live-bugun-olcum/<yüzey>__<genişlik>__<tema>.json

import { devices, type Browser, type BrowserContextOptions, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newLiveContext, type LiveShieldOptions } from "../../fixtures.ts";
import { repoRoot } from "../../paths.ts";

export const SHOTS_DIR = join(repoRoot(), ".claude", "arastirma", "ui-denetim", "shots", "bugun");
export const DATA_DIR = join(repoRoot(), "test-results", "live-bugun-olcum");
mkdirSync(SHOTS_DIR, { recursive: true });
mkdirSync(DATA_DIR, { recursive: true });

export type Theme = "acik" | "koyu";
export type Width = "360" | "393" | "412" | "768" | "1280";

const ANDROID_UA = devices["Pixel 7"].userAgent;

export const VIEWPORTS: Record<Width, BrowserContextOptions> = {
  "360": { viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3, userAgent: ANDROID_UA },
  "393": { viewport: { width: 393, height: 873 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3, userAgent: ANDROID_UA },
  "412": { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3, userAgent: ANDROID_UA },
  "768": { viewport: { width: 768, height: 1024 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, userAgent: ANDROID_UA },
  "1280": { viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1 },
};

/** Kapsam matrisi: açık tema her genişlikte, koyu en az 393 ve 1280'de. */
export const MATRIX: Array<{ width: Width; theme: Theme }> = [
  { width: "360", theme: "acik" },
  { width: "393", theme: "acik" },
  { width: "412", theme: "acik" },
  { width: "768", theme: "acik" },
  { width: "1280", theme: "acik" },
  { width: "393", theme: "koyu" },
  { width: "1280", theme: "koyu" },
];

export async function openContext(browser: Browser, width: Width, theme: Theme, label: string, shieldOptions?: LiveShieldOptions) {
  const { context, shield } = await newLiveContext(browser, {
    ...VIEWPORTS[width],
    locale: "tr-TR",
    timezoneId: "Europe/Istanbul",
    label: `bugun-audit ${label} ${width} ${theme}`,
    // Yalnız engellenen yazmanın SAHTE cevabını değiştirir (kalkan gevşemez).
    ...(shieldOptions ? { shield: shieldOptions } : {}),
  });
  const mode = theme === "koyu" ? "Karanlık" : "Aydınlık";
  // Uygulamanın kendi tema ayarı: yalnız bu context'in localStorage'ı (sunucuya yazmaz).
  await context.addInitScript((appearance) => {
    try {
      const key = "lumimate:settings";
      const current = JSON.parse(window.localStorage.getItem(key) || "{}") || {};
      current.appearanceMode = appearance;
      window.localStorage.setItem(key, JSON.stringify(current));
    } catch {
      // Depolama kapalıysa tema varsayılanda kalır.
    }
  }, mode);
  const page = await context.newPage();
  return { context, page, shield };
}

export async function settle(page: Page, extraMs = 1200) {
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);
  await page.waitForTimeout(extraMs);
}

export function shotName(surface: string, width: Width, theme: Theme, suffix = "") {
  return `${surface}${suffix ? `-${suffix}` : ""}__${width}__${theme}`;
}

export async function shot(page: Page, surface: string, width: Width, theme: Theme, suffix = "", fullPage = false) {
  const name = shotName(surface, width, theme, suffix);
  // Tam sayfa CSS ölçeğinde (dosya küçük kalsın); ilk ekran cihaz ölçeğinde (ayrıntı için).
  await page.screenshot({
    path: join(SHOTS_DIR, `${name}.png`),
    fullPage,
    animations: "disabled",
    caret: "hide",
    scale: fullPage ? "css" : "device",
  });
  return `${name}.png`;
}

type Row = Record<string, unknown>;

export type ScenarioOptions = {
  /** Sabit saat (Date.now); zamanlayıcılar çalışmaya devam eder. */
  clock?: Date;
  /** Görev listesi okuması: gerçek, uydurma satırlar, hata ya da hiç dönmeyen (yükleniyor). */
  tasks?: "real" | "error" | "hang" | Row[];
  /** Google Takvim etkinlik okumasının uydurma cevabı. */
  calendar?: unknown;
  /** getUser cevabındaki doğum günü (yalnız okuma cevabı değişir). */
  birthday?: string;
  /** İlk küçük adım önerisi (yalnız localStorage). */
  firstTask?: string;
  /** Engellenen yazma RPC'lerinin sahte sonuçları (ör. silme başarılı görünsün diye). allowRpcs KULLANILMAZ. */
  rpcResults?: Record<string, unknown>;
};

/** Yeni context + sayfa; okuma cevapları `page.route` ile değiştirilir (yazmalar yine kalkanda). */
export async function openScenario(browser: Browser, width: Width, theme: Theme, label: string, options: ScenarioOptions = {}) {
  const opened = await openContext(browser, width, theme, label, options.rpcResults ? { rpcResults: options.rpcResults } : undefined);
  const { page } = opened;
  const releases: Array<() => void> = [];

  if (options.firstTask) {
    await page.addInitScript((title) => {
      try {
        window.localStorage.setItem("lumimate:onboarding-first-task:v1", JSON.stringify({ title }));
      } catch {
        // depolama kapalı
      }
    }, options.firstTask);
  }
  if (options.clock) await page.clock.setFixedTime(options.clock);

  const tasks = options.tasks;
  if (tasks && tasks !== "real") {
    await page.route(/\/rest\/v1\/rpc\/list_tasks_in_date_range/, async (route) => {
      const request = route.request();
      if (request.method() !== "POST") return route.fallback();
      const origin = request.headers()["origin"] ?? "";
      const headers = {
        "access-control-allow-origin": origin,
        "access-control-allow-credentials": "true",
        "access-control-expose-headers": "content-range",
        vary: "Origin",
      };
      if (tasks === "error") {
        return route.fulfill({ status: 500, headers, json: { code: "XX000", message: "denetim: uydurma okuma hatası" } });
      }
      if (tasks === "hang") {
        await new Promise<void>((resolve) => releases.push(resolve));
        return route.fulfill({ status: 200, headers, json: [] }).catch(() => undefined);
      }
      const body = JSON.parse(request.postData() || "{}") as { p_from?: string; p_to?: string; p_cursor_id?: string | null };
      if (body.p_cursor_id) return route.fulfill({ status: 200, headers, json: [] });
      const rows = tasks.filter((row) => String(row.due_date) >= String(body.p_from) && String(row.due_date) <= String(body.p_to));
      return route.fulfill({ status: 200, headers, json: rows });
    });
  }

  if (options.calendar) {
    const payload = options.calendar;
    await page.route("**/api/integrations/google-calendar/events", (route) =>
      route.request().method() === "POST" ? route.fulfill({ status: 200, json: payload }) : route.fallback(),
    );
  }

  if (options.birthday) {
    const birthday = options.birthday;
    await page.route(/\/auth\/v1\/user(\?|$)/, async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      const response = await route.fetch();
      const json = (await response.json()) as { user_metadata?: Record<string, unknown> };
      json.user_metadata = { ...(json.user_metadata ?? {}), birth_date: birthday };
      return route.fulfill({ response, json });
    });
  }

  return {
    ...opened,
    async close() {
      releases.forEach((release) => release());
      await opened.context.close();
    },
  };
}

/** Açık paneli çeker ve ölçer; panelin içi kayıyorsa kaydırıp sonunu da çeker. */
export async function sheetShots(page: Page, surface: string, width: Width, theme: Theme) {
  const dialog = page.locator('[role="dialog"]:visible').last();
  await dialog.waitFor({ state: "visible", timeout: 10_000 });
  await page.waitForTimeout(900);
  const files = [await shot(page, surface, width, theme)];
  const info = await dialogInfo(page);
  const metrics = await measure(page, '[role="dialog"]');
  const scrolled = await page.evaluate(() => {
    const dialogs = Array.from(document.querySelectorAll('[role="dialog"]'));
    const top = dialogs[dialogs.length - 1];
    if (!top) return false;
    const scrollers = [top, ...Array.from(top.querySelectorAll("*"))].filter((el) => {
      const cs = getComputedStyle(el);
      return /(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 2;
    });
    scrollers.forEach((el) => el.scrollTo({ top: el.scrollHeight, behavior: "instant" as ScrollBehavior }));
    return scrollers.length > 0;
  });
  if (scrolled) {
    await page.waitForTimeout(400);
    files.push(await shot(page, surface, width, theme, "son"));
  }
  saveJson(shotName(surface, width, theme), { info, metrics });
  return files;
}

export async function closeSheet(page: Page) {
  await page.keyboard.press("Escape");
  await page.locator('[role="dialog"]:visible').first().waitFor({ state: "hidden", timeout: 5_000 }).catch(() => undefined);
  await page.waitForTimeout(500);
}

export function saveJson(name: string, value: unknown) {
  writeFileSync(join(DATA_DIR, `${name}.json`), JSON.stringify(value, null, 2));
}

/** Sayfayı üst / orta / son olarak ilk-ekran görüntüleriyle ve tam sayfa olarak çeker. */
export async function pageShots(page: Page, surface: string, width: Width, theme: Theme) {
  const files: string[] = [];
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior }));
  await page.waitForTimeout(300);
  files.push(await shot(page, surface, width, theme, "ust"));
  const { scrollHeight, innerHeight } = await page.evaluate(() => ({
    scrollHeight: document.documentElement.scrollHeight,
    innerHeight: window.innerHeight,
  }));
  if (scrollHeight > innerHeight * 1.5) {
    await page.evaluate(() =>
      window.scrollTo({ top: (document.documentElement.scrollHeight - window.innerHeight) / 2, behavior: "instant" as ScrollBehavior }),
    );
    await page.waitForTimeout(400);
    files.push(await shot(page, surface, width, theme, "orta"));
  }
  if (scrollHeight > innerHeight + 4) {
    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" as ScrollBehavior }));
    await page.waitForTimeout(400);
    files.push(await shot(page, surface, width, theme, "son"));
  }
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior }));
  await page.waitForTimeout(300);
  files.push(await shot(page, surface, width, theme, "tam", true));
  return files;
}

/**
 * Tarayıcıda ölçüm. `scope` verilirse yalnız o öğenin içi (ör. açık panel). Dokunma hedefinin etkili vuruş alanı
 * `elementFromPoint` ile merkezden dışa doğru yoklanır (pseudo-element ile büyütülmüş alanı da sayar, üstünü kapatan
 * öğeyi de yakalar).
 */
export async function measure(page: Page, scope?: string) {
  return page.evaluate((scopeSelector) => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const doc = document.documentElement;
    // Kapsam: eşleşen GÖRÜNÜR öğelerin sonuncusu (kapalı paneller de DOM'da role=dialog taşıyabilir).
    const scoped = scopeSelector
      ? Array.from(document.querySelectorAll(scopeSelector)).filter((el) => {
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none";
        })
      : [];
    const root: Element = scoped[scoped.length - 1] || document.body;

    const round = (n: number) => Math.round(n * 10) / 10;
    const rectOf = (el: Element) => {
      const r = el.getBoundingClientRect();
      return { x: round(r.left), y: round(r.top + window.scrollY), w: round(r.width), h: round(r.height) };
    };
    const isVisible = (el: Element) => {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return false;
      let node: Element | null = el;
      while (node) {
        const cs = getComputedStyle(node);
        if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) return false;
        if (node.getAttribute("aria-hidden") === "true" && node !== el) return false;
        node = node.parentElement;
      }
      return true;
    };
    const label = (el: Element) =>
      (
        el.getAttribute("aria-label") ||
        (el as HTMLElement).innerText ||
        el.getAttribute("title") ||
        el.getAttribute("placeholder") ||
        el.tagName.toLowerCase()
      )
        .trim()
        .replace(/\s+/g, " ")
        .slice(0, 70);
    const path = (el: Element) => {
      const parts: string[] = [];
      let node: Element | null = el;
      for (let i = 0; node && i < 4; i += 1) {
        const cls = (node.getAttribute("class") || "").split(/\s+/).filter(Boolean).slice(0, 3).join(".");
        parts.unshift(`${node.tagName.toLowerCase()}${cls ? `.${cls}` : ""}`);
        node = node.parentElement;
      }
      return parts.join(" > ").slice(0, 220);
    };

    const interactiveSelector =
      'a[href], button, input, select, textarea, summary, [role="button"], [role="link"], [role="switch"], [role="tab"], [role="checkbox"], [role="radio"], [role="option"], [role="menuitem"], [tabindex]:not([tabindex="-1"])';
    const interactive = Array.from(root.querySelectorAll(interactiveSelector)).filter(
      (el) => isVisible(el) && !(el as HTMLButtonElement).disabled && !el.closest('[inert]'),
    );
    // İç içe tıklanabilirlerde dıştakini say (ör. buton içindeki span[role]).
    const targets = interactive.filter((el) => !interactive.some((other) => other !== el && other.contains(el)));

    const scrollBefore = window.scrollY;
    const hits = targets.map((el) => {
      (el as HTMLElement).scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" as ScrollBehavior });
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const owns = (x: number, y: number) => {
        if (x < 0 || y < 0 || x >= vw || y >= vh) return false;
        const hit = document.elementFromPoint(x, y);
        return Boolean(hit && (hit === el || el.contains(hit)));
      };
      const centerOwned = owns(cx, cy);
      let coveredBy: string | null = null;
      if (!centerOwned) {
        const hit = document.elementFromPoint(cx, cy);
        coveredBy = hit ? path(hit) : null;
      }
      const reach = (dx: number, dy: number, limit: number) => {
        let d = 0;
        while (d < limit && owns(cx + dx * (d + 1), cy + dy * (d + 1))) d += 1;
        return d;
      };
      const left = centerOwned ? reach(-1, 0, r.width / 2 + 40) : 0;
      const right = centerOwned ? reach(1, 0, r.width / 2 + 40) : 0;
      const up = centerOwned ? reach(0, -1, r.height / 2 + 40) : 0;
      const down = centerOwned ? reach(0, 1, r.height / 2 + 40) : 0;
      return {
        name: label(el),
        tag: el.tagName.toLowerCase(),
        rect: rectOf(el),
        hitW: centerOwned ? left + right + 1 : 0,
        hitH: centerOwned ? up + down + 1 : 0,
        coveredBy,
        path: path(el),
      };
    });
    window.scrollTo({ top: scrollBefore, behavior: "instant" as ScrollBehavior });

    const smallTargets = hits.filter((t) => t.hitW < 44 || t.hitH < 44);

    // Görsel olarak birbirine çok yakın tıklanabilirler (< 8px).
    const closePairs: Array<{ a: string; b: string; gap: number; axis: string }> = [];
    for (let i = 0; i < hits.length; i += 1) {
      for (let j = i + 1; j < hits.length; j += 1) {
        const a = hits[i].rect;
        const b = hits[j].rect;
        const hGap = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w));
        const vGap = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h));
        const overlapsV = vGap < 0;
        const overlapsH = hGap < 0;
        if (overlapsV && hGap >= 0 && hGap < 8) closePairs.push({ a: hits[i].name, b: hits[j].name, gap: round(hGap), axis: "yatay" });
        else if (overlapsH && vGap >= 0 && vGap < 8) closePairs.push({ a: hits[i].name, b: hits[j].name, gap: round(vGap), axis: "dikey" });
        else if (overlapsH && overlapsV) closePairs.push({ a: hits[i].name, b: hits[j].name, gap: -1, axis: "üst üste" });
      }
    }

    // Metin öğeleri: kırpılma, küçük punto, dar satır yüksekliği, viewport dışı.
    const all = Array.from(root.querySelectorAll("*")).filter((el) => isVisible(el));
    const hasOwnText = (el: Element) =>
      Array.from(el.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent || "").trim().length > 0);
    const clipped: Array<Record<string, unknown>> = [];
    const smallText = new Map<string, Record<string, unknown>>();
    const tightLines: Array<Record<string, unknown>> = [];
    const offscreen: Array<Record<string, unknown>> = [];
    for (const el of all) {
      const cs = getComputedStyle(el);
      const he = el as HTMLElement;
      if (hasOwnText(el)) {
        const fs = parseFloat(cs.fontSize);
        const text = (he.innerText || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 60);
        if (fs < 12 && text) smallText.set(`${text}|${fs}`, { text, fontSize: fs, path: path(el) });
        const lh = parseFloat(cs.lineHeight);
        const lines = Number.isFinite(lh) && lh > 0 ? Math.round(he.getBoundingClientRect().height / lh) : 1;
        if (Number.isFinite(lh) && lh / fs < 1.15 && lines >= 2) {
          tightLines.push({ text, fontSize: fs, lineHeight: lh, ratio: round(lh / fs), lines, path: path(el) });
        }
        const clipsX = cs.overflowX !== "visible" || cs.textOverflow === "ellipsis";
        const clamp = cs.webkitLineClamp && cs.webkitLineClamp !== "none";
        if ((clipsX && he.scrollWidth > he.clientWidth + 1) || ((clamp || cs.overflowY !== "visible") && he.scrollHeight > he.clientHeight + 2)) {
          clipped.push({
            text: (el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 90),
            clientW: he.clientWidth,
            scrollW: he.scrollWidth,
            clientH: he.clientHeight,
            scrollH: he.scrollHeight,
            ellipsis: cs.textOverflow === "ellipsis",
            lineClamp: clamp ? cs.webkitLineClamp : null,
            path: path(el),
          });
        }
      }
      const r = el.getBoundingClientRect();
      if (r.right > vw + 1 || r.left < -1) {
        // Yatay kaydırıcı ya da kırpan ata içindeyse sayma.
        let clippedByAncestor = false;
        let node = el.parentElement;
        while (node && node !== document.body) {
          const ncs = getComputedStyle(node);
          if (ncs.overflowX !== "visible") {
            clippedByAncestor = true;
            break;
          }
          node = node.parentElement;
        }
        if (!clippedByAncestor && (hasOwnText(el) || el.matches(interactiveSelector))) {
          offscreen.push({ name: label(el), rect: rectOf(el), path: path(el) });
        }
      }
    }

    // Kart içi dolgu: köşeli ve zeminli/kenarlıklı kutular; içerik kenara en yakın mesafe.
    const cards: Array<Record<string, unknown>> = [];
    for (const el of all) {
      const cs = getComputedStyle(el);
      const radius = parseFloat(cs.borderTopLeftRadius);
      const hasSurface =
        (cs.backgroundColor !== "rgba(0, 0, 0, 0)" && cs.backgroundColor !== "transparent") ||
        cs.borderTopWidth !== "0px" ||
        (cs.backdropFilter && cs.backdropFilter !== "none");
      const r = el.getBoundingClientRect();
      if (!(radius >= 14 && hasSurface && r.width >= 160 && r.height >= 56)) continue;
      if (el.matches(interactiveSelector) && r.height < 60) continue;
      const leaves = Array.from(el.querySelectorAll("*")).filter(
        (child) => isVisible(child) && (hasOwnText(child) || child.matches("svg, img, input, button")),
      );
      if (leaves.length === 0) continue;
      let minL = Infinity;
      let minR = Infinity;
      let minT = Infinity;
      let minB = Infinity;
      for (const leaf of leaves) {
        const lr = leaf.getBoundingClientRect();
        if (lr.width < 1 || lr.height < 1) continue;
        minL = Math.min(minL, lr.left - r.left);
        minR = Math.min(minR, r.right - lr.right);
        minT = Math.min(minT, lr.top - r.top);
        minB = Math.min(minB, r.bottom - lr.bottom);
      }
      cards.push({
        name: label(el).slice(0, 50),
        rect: rectOf(el),
        radius,
        padding: { l: round(minL), r: round(minR), t: round(minT), b: round(minB) },
        cssPadding: cs.padding,
        path: path(el),
      });
    }

    // Sabit/yapışkan çubuklar ve sayfa sonunda içeriğin altta kalıp kalmadığı.
    const fixedBars = Array.from(document.querySelectorAll("body *"))
      .filter((el) => {
        const cs = getComputedStyle(el);
        return (cs.position === "fixed" || cs.position === "sticky") && isVisible(el);
      })
      .map((el) => ({ name: label(el).slice(0, 40), position: getComputedStyle(el).position, z: getComputedStyle(el).zIndex, rect: el.getBoundingClientRect().toJSON(), path: path(el) }))
      .filter((bar) => bar.rect.width > vw * 0.5 || bar.rect.height > 30);

    return {
      viewport: { vw, vh },
      doc: { scrollWidth: doc.scrollWidth, clientWidth: doc.clientWidth, scrollHeight: doc.scrollHeight, bodyScrollWidth: document.body.scrollWidth },
      horizontalOverflow: doc.scrollWidth > doc.clientWidth + 1,
      targets: hits,
      smallTargets,
      closePairs,
      clipped,
      smallText: Array.from(smallText.values()),
      tightLines,
      offscreen,
      cards,
      fixedBars,
    };
  }, scope ?? null);
}

/** Sayfa sonunda ana içeriğin son öğesi ile alttaki sabit çubuk arasındaki mesafe (negatifse içerik altta kalıyor). */
export async function bottomClearance(page: Page) {
  return page.evaluate(async () => {
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" as ScrollBehavior });
    await new Promise((r) => setTimeout(r, 300));
    const vh = window.innerHeight;
    const main = document.querySelector("main");
    if (!main) return null;
    let contentBottom = 0;
    let lastName = "";
    for (const el of Array.from(main.querySelectorAll("*"))) {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (r.width < 1 || r.height < 1 || cs.visibility === "hidden" || cs.display === "none") continue;
      if (cs.position === "fixed") continue;
      if (r.bottom > contentBottom) {
        contentBottom = r.bottom;
        lastName = ((el as HTMLElement).innerText || el.getAttribute("aria-label") || el.tagName).trim().slice(0, 50);
      }
    }
    const bottomBars = Array.from(document.querySelectorAll("nav, [class*='nav'], [class*='Nav']"))
      .filter((el) => getComputedStyle(el).position === "fixed")
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.top > vh / 2 && r.height > 20);
    const navTop = bottomBars.length ? Math.min(...bottomBars.map((r) => r.top)) : vh;
    return { contentBottom: Math.round(contentBottom), navTop: Math.round(navTop), clearance: Math.round(navTop - contentBottom), lastName, vh };
  });
}

/**
 * Görünen metinlerin gerçek piksellerden kontrastı: ekran görüntüsü (cihaz ölçeği) tarayıcıda canvas'a çizilir, her
 * metin kutusunda en sık renk zemin, zeminden en uzak (%97 dilim) renk yazı sayılır. Cam zeminde CSS renginden daha
 * dürüsttür; ince yazıda kenar yumuşatma oranı biraz düşürebilir.
 */
export async function contrastScan(page: Page, scope?: string) {
  const dpr = await page.evaluate(() => window.devicePixelRatio);
  const items = await page.evaluate((scopeSelector) => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const roots = scopeSelector
      ? Array.from(document.querySelectorAll(scopeSelector)).filter((el) => el.getBoundingClientRect().height > 0)
      : [document.body];
    const root = roots[roots.length - 1] ?? document.body;
    const out: Array<{ text: string; x: number; y: number; w: number; h: number; fontSize: number; weight: string; color: string }> = [];
    for (const el of Array.from(root.querySelectorAll("*"))) {
      const own = Array.from(el.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent || "").trim().length > 1);
      if (!own) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === "hidden" || Number(cs.opacity) === 0 || el.closest("[aria-hidden=true]") || el.closest(".sr-only")) continue;
      const range = document.createRange();
      range.selectNodeContents(el);
      const r = range.getBoundingClientRect();
      if (r.width < 4 || r.height < 6 || r.top < 0 || r.left < 0 || r.bottom > vh || r.right > vw) continue;
      // Üstü başka katmanla örtülü metni atla (ör. sabit çubuğun altında kalan).
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!hit || !(hit === el || el.contains(hit) || hit.contains(el))) continue;
      out.push({
        text: (el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 50),
        x: r.left,
        y: r.top,
        w: r.width,
        h: r.height,
        fontSize: parseFloat(cs.fontSize),
        weight: cs.fontWeight,
        color: cs.color,
      });
    }
    return out.slice(0, 80);
  }, scope ?? null);
  const png = await page.screenshot({ animations: "disabled", caret: "hide" });
  const b64 = png.toString("base64");
  return page.evaluate(
    async ({ b64: data, items: list, dpr: ratio }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${data}`;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return [];
      ctx.drawImage(img, 0, 0);
      const lin = (v: number) => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
      };
      const lum = (r: number, g: number, b: number) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
      return list.map((item) => {
        const x = Math.floor(item.x * ratio);
        const y = Math.floor(item.y * ratio);
        const w = Math.max(1, Math.floor(item.w * ratio));
        const h = Math.max(1, Math.floor(item.h * ratio));
        const px = ctx.getImageData(x, y, Math.min(w, canvas.width - x), Math.min(h, canvas.height - y)).data;
        const counts = new Map<number, number>();
        for (let i = 0; i < px.length; i += 4) {
          const key = ((px[i] >> 3) << 10) | ((px[i + 1] >> 3) << 5) | (px[i + 2] >> 3);
          counts.set(key, (counts.get(key) ?? 0) + 1);
        }
        let bgKey = 0;
        let best = -1;
        counts.forEach((count, key) => {
          if (count > best) {
            best = count;
            bgKey = key;
          }
        });
        const bg = [((bgKey >> 10) & 31) * 8 + 4, ((bgKey >> 5) & 31) * 8 + 4, (bgKey & 31) * 8 + 4];
        const lBg = lum(bg[0], bg[1], bg[2]);
        const diffs: number[] = [];
        const lums: number[] = [];
        for (let i = 0; i < px.length; i += 4) {
          const l = lum(px[i], px[i + 1], px[i + 2]);
          lums.push(l);
          diffs.push(Math.abs(l - lBg));
        }
        const order = diffs.map((d, i) => [d, i] as const).sort((a, b) => a[0] - b[0]);
        const pick = order[Math.floor(order.length * 0.97)] ?? order[order.length - 1];
        const lText = lums[pick[1]];
        const ratioValue = (Math.max(lText, lBg) + 0.05) / (Math.min(lText, lBg) + 0.05);
        return { ...item, bg: `rgb(${bg.join(",")})`, contrast: Math.round(ratioValue * 100) / 100 };
      });
    },
    { b64, items, dpr },
  );
}

/** Açık panelin (role=dialog) ölçüleri: ekrana sığıyor mu, içi kayıyor mu, kapat görünüyor mu. */
export async function dialogInfo(page: Page) {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const dialogs = Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"]')).filter((el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none";
    });
    return dialogs.map((dialog) => {
      const r = dialog.getBoundingClientRect();
      const scrollers = [dialog, ...Array.from(dialog.querySelectorAll("*"))]
        .filter((el) => {
          const cs = getComputedStyle(el);
          return /(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 2;
        })
        .map((el) => ({ clientH: el.clientHeight, scrollH: el.scrollHeight, cls: (el.getAttribute("class") || "").slice(0, 80) }));
      const buttons = Array.from(dialog.querySelectorAll("button, a[href]")).map((b) => {
        const br = b.getBoundingClientRect();
        return {
          name: (b.getAttribute("aria-label") || (b as HTMLElement).innerText || "").trim().replace(/\s+/g, " ").slice(0, 40),
          top: Math.round(br.top),
          bottom: Math.round(br.bottom),
          inView: br.top >= 0 && br.bottom <= vh && br.left >= 0 && br.right <= vw,
          w: Math.round(br.width),
          h: Math.round(br.height),
        };
      });
      return {
        label: dialog.getAttribute("aria-label") || dialog.getAttribute("aria-labelledby") || "",
        title: (dialog.querySelector("h1, h2, h3")?.textContent || "").trim().slice(0, 60),
        rect: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
        fitsViewport: r.top >= -1 && r.bottom <= vh + 1 && r.left >= -1 && r.right <= vw + 1,
        scrollers,
        buttons,
      };
    });
  });
}
