// Birden çok Google hesabı + Google Görevler (PR #98) CANLI doğrulaması: gerçek hesap verisiyle, sahte okuma cevabı YOK.
// Ayarlar › AI › Bağlantılar › Google Takvim (hesap satırları, varsayılan işareti, eylem düğmeleri, paneller) ile Bugün ve
// Plan'daki Google etkinlikleri 393×852 (telefon) ve 1280×800'de, açık ve koyu temada görüntülenir ve ölçülür.
//
// Salt okunur: veri yazan hiçbir düğmeye basılmaz. Yalnız panel AÇAN düğmelere (Bağla / Hesap ekle / Kaldır: / Yeniden
// bağla: / İzin ver: / Takvimler) dokunulur; panel X ("Kapat") ile kapatılır. "Varsayılan yap" (doğrudan yazar), panel
// içindeki "Kaldır", "Devam et" (Google'a gider), "Kaydet" ve "Çıkış yap"a basılmaz. Yazmalar zaten fixtures.ts'teki
// kalkandan geçer; test sonunda kalkanın hiçbir yazma yutmadığı da doğrulanır.
//
// Görüntüler: .claude/arastirma/ui-denetim/coklu-hesap/<yüzey>__<genişlik>__<tema>.png (e-posta görünebilir; repo'ya
// girmez). Ölçümler (e-postalar maskeli, etkinlik başlıkları yazılmaz): test-results/live-coklu-hesap/*.json.
// Çalıştırma (apps/web içinden; varsayılan hedef canlı):
//   npx playwright test --config tests/live/playwright.config.ts audit/coklu-hesap --workers 4

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Browser, Locator, Page, Response } from "@playwright/test";
import { expect, newLiveContext, test } from "../../fixtures.ts";
import { repoRoot } from "../../paths.ts";

const OUT = join(repoRoot(), ".claude", "arastirma", "ui-denetim", "coklu-hesap");
const DATA = join(repoRoot(), "test-results", "live-coklu-hesap");
mkdirSync(OUT, { recursive: true });
mkdirSync(DATA, { recursive: true });

type Theme = "acik" | "koyu";
type VpId = "393" | "1280";
type Vp = { id: VpId; width: number; height: number; phone: boolean; touch: boolean; dpr: number };

const VPS: Record<VpId, Vp> = {
  "393": { id: "393", width: 393, height: 852, phone: true, touch: true, dpr: 3 },
  "1280": { id: "1280", width: 1280, height: 800, phone: false, touch: false, dpr: 1 },
};

const COMBOS: [VpId, Theme][] = [
  ["393", "acik"],
  ["393", "koyu"],
  ["1280", "acik"],
  ["1280", "koyu"],
];

const OPEN_SHEET = 'section[role="dialog"].lm-sheet[data-state="open"]';
const CALENDAR_API = "/api/integrations/google-calendar";
const EVENTS_API = "/api/integrations/google-calendar/events";

/** Panel açan (veri yazmayan) düğmeler. Bunun dışındaki hiçbir düğmeye basılmaz. */
const SAFE_OPENER = /^(Bağla: Google Takvim|Hesap ekle: Google Takvim|Kaldır: .+|Yeniden bağla: .+|İzin ver: Google Görevler, .+|Plan ve Bugün'deki takvimleri seç)$/;
const FORBIDDEN = /Varsayılan yap|Çıkış|Devam et|Kaydet|Google'a devam/;

test.describe.configure({ mode: "parallel" });
test.use({ actionTimeout: 15_000, navigationTimeout: 60_000 });

const mask = (value: string) => value.replace(/[^\s@<>()]+@[^\s@<>()]+/g, "<e-posta>");
const pathOnly = (url: string) => {
  try {
    const parsed = new URL(url);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return "<url>";
  }
};

function shotPath(surface: string, vp: Vp, theme: Theme) {
  return join(OUT, `${surface}__${vp.id}__${theme}.png`);
}

async function shot(page: Page, surface: string, vp: Vp, theme: Theme, opts: { full?: boolean; locator?: Locator } = {}) {
  const options = {
    path: shotPath(surface, vp, theme),
    animations: "disabled" as const,
    caret: "hide" as const,
    scale: "css" as const,
    // Gizli değerler (kişisel API anahtar ön eki, takvim adresi) bu ekranda görünmez ama yine de maskelenir.
    mask: [page.locator('[class*="apiPrefix"], [class*="apiCode"]')],
    maskColor: "#ff00ff",
  };
  if (opts.locator) await opts.locator.screenshot(options);
  else await page.screenshot({ ...options, fullPage: Boolean(opts.full) });
}

function saveData(name: string, data: unknown) {
  writeFileSync(join(DATA, `${name}.json`), JSON.stringify(data, null, 2));
}

// --- Bağlam ve gözlem ---------------------------------------------------------------------------------------------

async function openLive(browser: Browser, vp: Vp, theme: Theme, label: string) {
  const { context, shield } = await newLiveContext(browser, {
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: vp.dpr,
    isMobile: vp.phone,
    hasTouch: vp.touch,
    locale: "tr-TR",
    timezoneId: "Europe/Istanbul",
    reducedMotion: "reduce",
    colorScheme: theme === "koyu" ? "dark" : "light",
    label: `coklu-hesap:${label}`,
  });
  // Tema yalnız uygulamanın yerel ayarına yazılır (sunucuya gitmez); diğer yerel ayarlar korunur.
  const mode = theme === "koyu" ? "Karanlık" : "Aydınlık";
  await context.addInitScript((appearanceMode) => {
    try {
      const raw = localStorage.getItem("lumimate:settings");
      const current = raw ? JSON.parse(raw) : {};
      if (current.appearanceMode !== appearanceMode) localStorage.setItem("lumimate:settings", JSON.stringify({ ...current, appearanceMode }));
    } catch {
      /* depolama yoksa tema sistemde kalır */
    }
  }, mode);
  const page = await context.newPage();
  return { context, shield, page };
}

type Watch = {
  console: string[];
  pageErrors: string[];
  failedRequests: string[];
  httpErrors: string[];
  pending: Promise<unknown>[];
  calendarConnection: unknown[];
  events: unknown[];
};

/** Konsol hata/uyarıları, sayfa hataları, başarısız ağ istekleri, ≥400 cevaplar ve takvim cevaplarının maskeli özeti. */
function watch(page: Page): Watch {
  const log: Watch = { console: [], pageErrors: [], failedRequests: [], httpErrors: [], pending: [], calendarConnection: [], events: [] };
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") log.console.push(`${message.type()}: ${mask(message.text()).slice(0, 300)}`);
  });
  page.on("pageerror", (error) => log.pageErrors.push(mask(String(error)).slice(0, 300)));
  page.on("requestfailed", (request) => {
    // `_rsc`: Next'in sayfa önceden yüklemesi (gezinme/kapanışta iptal edilmesi olağandır); tür ayrıca yazılır.
    const rsc = new URL(request.url()).searchParams.has("_rsc") ? " (rsc önyükleme)" : "";
    log.failedRequests.push(`${request.method()} ${request.resourceType()} ${pathOnly(request.url())}${rsc} ${request.failure()?.errorText ?? ""}`);
  });
  page.on("response", (response) => {
    const url = new URL(response.url());
    if (response.status() >= 400) log.httpErrors.push(`${response.status()} ${response.request().method()} ${pathOnly(response.url())}`);
    if (url.pathname === CALENDAR_API && response.request().method() === "GET") log.pending.push(summarizeConnection(response).then((s) => log.calendarConnection.push(s)));
    if (url.pathname === EVENTS_API && response.request().method() === "POST") log.pending.push(summarizeEvents(response).then((s) => log.events.push(s)));
  });
  return log;
}

async function finishWatch(log: Watch) {
  await Promise.allSettled(log.pending);
  return {
    console: log.console,
    pageErrors: log.pageErrors,
    failedRequests: log.failedRequests,
    httpErrors: log.httpErrors,
    calendarConnection: log.calendarConnection,
    events: log.events,
  };
}

type Rec = Record<string, unknown>;
const isRec = (value: unknown): value is Rec => typeof value === "object" && value !== null && !Array.isArray(value);

/** GET /api/integrations/google-calendar: hesap sayısı ve durumları (e-posta ve kimlik yazılmaz). */
async function summarizeConnection(response: Response) {
  const body: unknown = await response.json().catch(() => null);
  if (!isRec(body)) return { status: response.status(), body: "json değil" };
  const accounts = Array.isArray(body.accounts) ? body.accounts.filter(isRec) : [];
  return {
    status: response.status(),
    enabled: body.enabled,
    maxAccounts: body.maxAccounts,
    accountCount: accounts.length,
    accounts: accounts.map((account, index) => ({
      index,
      status: account.status,
      lastError: account.lastError ?? null,
      isDefault: account.isDefault,
      capabilities: account.capabilities,
      calendarIdCount: Array.isArray(account.calendarIds) ? account.calendarIds.length : null,
    })),
    keys: Object.keys(body),
  };
}

/** POST …/events: genel durum, hesap durumları, gün başına etkinlik sayısı (başlık yazılmaz). */
async function summarizeEvents(response: Response) {
  const request = response.request();
  let range: unknown = null;
  try {
    range = JSON.parse(request.postData() ?? "null");
  } catch {
    range = null;
  }
  const body: unknown = await response.json().catch(() => null);
  if (!isRec(body)) return { status: response.status(), range, body: "json değil" };
  const accounts = Array.isArray(body.accounts) ? body.accounts.filter(isRec) : [];
  const events = Array.isArray(body.events) ? body.events.filter(isRec) : [];
  const accountIndex = new Map(accounts.map((account, index) => [String(account.id), index]));
  const perDate: Record<string, number> = {};
  const perAccount: Record<string, number> = {};
  for (const event of events) {
    const start = isRec(event.start) ? String(event.start.date) : "?";
    perDate[start] = (perDate[start] ?? 0) + 1;
    const key = `hesap${accountIndex.get(String(event.accountId)) ?? "?"}`;
    perAccount[key] = (perAccount[key] ?? 0) + 1;
  }
  return {
    status: response.status(),
    range,
    enabled: body.enabled,
    connection: body.status,
    accounts: accounts.map((account, index) => ({ index, status: account.status, hidden: account.hidden, partial: account.partial, error: account.error ?? null })),
    eventCount: events.length,
    calendarCount: Array.isArray(body.calendars) ? body.calendars.length : null,
    perDate,
    perAccount,
    partial: body.partial,
    truncated: body.truncated,
    hidden: body.hidden,
  };
}

async function assertLoggedIn(page: Page) {
  const path = new URL(page.url()).pathname;
  if (path === "/login" || path.startsWith("/login")) throw new Error("Giriş ekranına düştü: oturum geçersiz (npm run session:login gerekli).");
}

/** Görülmemişse tanıtım katmanını kapatır (yalnız localStorage). */
async function dismissIntro(page: Page) {
  const intro = page.locator('[role="dialog"][aria-modal="true"]').filter({ hasNot: page.locator(".lm-sheet-handle") });
  if (!(await intro.first().isVisible().catch(() => false))) return false;
  const skip = intro.getByRole("button", { name: /Şimdilik geç|Kapat|Sonra/i }).first();
  if (await skip.isVisible().catch(() => false)) await skip.click();
  else await page.keyboard.press("Escape");
  await page.waitForTimeout(600);
  return true;
}

// --- Tarayıcıda ölçüm ---------------------------------------------------------------------------------------------

/**
 * `rootSelector` içindeki görünür etkileşimli öğeler: kutu, etkin vuruş alanı (merkezden dışa elementFromPoint; ::after
 * uzatmaları dahil), vuruş alanı örtüşmeleri; kesilen metin, kökün ve belgenin yatay taşması.
 */
async function measureRoot(page: Page, rootSelector: string) {
  return page.evaluate((selector) => {
    const roots = document.querySelectorAll<HTMLElement>(selector);
    const root = roots[roots.length - 1];
    if (!root) return null;
    const maskText = (value: string) => value.replace(/[^\s@<>()]+@[^\s@<>()]+/g, "<e-posta>").replace(/\s+/g, " ").trim().slice(0, 90);
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return false;
      if (el.closest("[aria-hidden='true'], [inert]")) return false;
      for (let node: Element | null = el; node; node = node.parentElement) {
        const cs = getComputedStyle(node);
        if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) < 0.02) return false;
      }
      return true;
    };
    const targetSel = "button, a[href], [role='button'], [role='switch'], [role='checkbox'], label, input:not([type='hidden']), select, textarea";
    const targets = Array.from(root.querySelectorAll<HTMLElement>(targetSel))
      .filter(visible)
      .filter((el) => (el.tagName === "LABEL" ? Boolean(el.querySelector("input")) : true))
      .filter((el) => !(el.tagName === "INPUT" && el.closest("label")));
    const scrollers = Array.from(document.querySelectorAll<HTMLElement>(".lm-sheet-body"));
    const saved = { x: window.scrollX, y: window.scrollY, s: scrollers.map((s) => s.scrollTop) };
    const hits = (el: Element, x: number, y: number) => {
      if (x < 0 || y < 0 || x >= vw || y >= vh) return false;
      const at = document.elementFromPoint(x, y);
      return Boolean(at && (at === el || el.contains(at) || (el.tagName === "LABEL" && at.closest("label") === el)));
    };
    const hitBox = (el: HTMLElement) => {
      const r = el.getBoundingClientRect();
      const after = getComputedStyle(el, "::after");
      const px = (v: string) => (v === "auto" || after.content === "none" || after.position !== "absolute" ? 0 : parseFloat(v) || 0);
      return { top: r.top + px(after.top), bottom: r.bottom - px(after.bottom), left: r.left + px(after.left), right: r.right - px(after.right) };
    };
    const controls = targets.map((el) => {
      const name = maskText(el.getAttribute("aria-label") ?? el.innerText ?? "");
      const r0 = el.getBoundingClientRect();
      let effective: { w: number; h: number } | "örtülü" | null = null;
      if (r0.width < 44 || r0.height < 44) {
        el.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" as ScrollBehavior });
        const r = el.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        if (!hits(el, cx, cy)) effective = "örtülü";
        else {
          let left = 0;
          let right = 0;
          let up = 0;
          let down = 0;
          while (left < 40 && hits(el, cx - left - 1, cy)) left += 1;
          while (right < 40 && hits(el, cx + right + 1, cy)) right += 1;
          while (up < 40 && hits(el, cx, cy - up - 1)) up += 1;
          while (down < 40 && hits(el, cx, cy + down + 1)) down += 1;
          effective = { w: left + right + 1, h: up + down + 1 };
        }
      }
      return { el, name, tag: el.tagName.toLowerCase(), w: Math.round(r0.width), h: Math.round(r0.height), effective };
    });
    window.scrollTo(saved.x, saved.y);
    scrollers.forEach((s, i) => (s.scrollTop = saved.s[i] ?? 0));

    const overlaps: unknown[] = [];
    for (let i = 0; i < controls.length; i += 1) {
      for (let j = i + 1; j < controls.length; j += 1) {
        const a = controls[i];
        const b = controls[j];
        if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
        const ra = hitBox(a.el);
        const rb = hitBox(b.el);
        const w = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
        const h = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
        if (w > 0.5 && h > 0.5) overlaps.push({ a: a.name, b: b.name, w: Math.round(w), h: Math.round(h) });
      }
    }

    const clipped: unknown[] = [];
    const offscreen: unknown[] = [];
    for (const el of Array.from(root.querySelectorAll<HTMLElement>("*")).filter(visible)) {
      const cs = getComputedStyle(el);
      const ownText = Array.from(el.childNodes).some((n) => n.nodeType === 3 && (n.textContent ?? "").trim());
      const clampy = cs.textOverflow === "ellipsis" || cs.webkitLineClamp !== "none" || ["hidden", "clip"].includes(cs.overflowX);
      if (ownText && clampy && !el.classList.contains("sr-only") && el.clientWidth > 1) {
        if (el.scrollWidth > el.clientWidth + 1 || (cs.webkitLineClamp !== "none" && el.scrollHeight > el.clientHeight + 1)) {
          clipped.push({ text: maskText(el.innerText), sw: el.scrollWidth, cw: el.clientWidth, sh: el.scrollHeight, ch: el.clientHeight });
        }
      }
      const r = el.getBoundingClientRect();
      if (ownText && (r.right > vw + 0.5 || r.left < -0.5)) offscreen.push({ text: maskText(el.innerText), left: Math.round(r.left), right: Math.round(r.right) });
    }
    const rr = root.getBoundingClientRect();
    return {
      viewport: { vw, vh },
      appearance: document.documentElement.dataset.appearance ?? null,
      rootRect: { x: Math.round(rr.left), y: Math.round(rr.top), w: Math.round(rr.width), h: Math.round(rr.height) },
      rootOverflowX: root.scrollWidth > root.clientWidth + 1,
      docOverflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      controls: controls.map((c) => ({ name: c.name, tag: c.tag, w: c.w, h: c.h, effective: c.effective })),
      smallTargets: controls
        .filter((c) => c.effective === "örtülü" || (c.effective !== null && (c.effective.w < 44 || c.effective.h < 44)))
        .map((c) => ({ name: c.name, tag: c.tag, w: c.w, h: c.h, effective: c.effective })),
      overlaps,
      clipped,
      offscreen,
    };
  }, rootSelector);
}

// --- Paneller ----------------------------------------------------------------------------------------------------

async function waitSheet(page: Page) {
  const sheet = page.locator(OPEN_SHEET).last();
  await sheet.waitFor({ state: "visible", timeout: 10_000 });
  await page.waitForTimeout(900);
  return sheet;
}

/** Açık panelin özeti: başlık, açıklama (maskeli), düğmeler, X'in kutusu ve etkin vuruş alanı. */
async function sheetFacts(page: Page) {
  return page.evaluate((selector) => {
    const sheets = document.querySelectorAll<HTMLElement>(selector);
    const sheet = sheets[sheets.length - 1];
    if (!sheet) return null;
    const maskText = (value: string) => value.replace(/[^\s@<>()]+@[^\s@<>()]+/g, "<e-posta>").replace(/\s+/g, " ").trim();
    const close = sheet.querySelector<HTMLElement>('button[aria-label="Kapat"]');
    const cr = close?.getBoundingClientRect();
    const body = sheet.querySelector<HTMLElement>(".lm-sheet-body");
    const r = sheet.getBoundingClientRect();
    let closeHit: { w: number; h: number } | null = null;
    if (close && cr) {
      const cx = cr.left + cr.width / 2;
      const cy = cr.top + cr.height / 2;
      const hits = (x: number, y: number) => {
        const at = document.elementFromPoint(x, y);
        return Boolean(at && (at === close || close.contains(at)));
      };
      let l = 0;
      let rt = 0;
      let u = 0;
      let d = 0;
      while (l < 40 && hits(cx - l - 1, cy)) l += 1;
      while (rt < 40 && hits(cx + rt + 1, cy)) rt += 1;
      while (u < 40 && hits(cx, cy - u - 1)) u += 1;
      while (d < 40 && hits(cx, cy + d + 1)) d += 1;
      closeHit = hits(cx, cy) ? { w: l + rt + 1, h: u + d + 1 } : null;
    }
    return {
      title: maskText(sheet.querySelector("h2")?.textContent ?? ""),
      description: maskText(sheet.querySelector(".lm-sheet-head p")?.textContent ?? ""),
      buttons: Array.from(sheet.querySelectorAll<HTMLElement>(".lm-sheet-body button, .lm-sheet-body a[href]")).map((b) => ({
        text: maskText(b.innerText),
        label: maskText(b.getAttribute("aria-label") ?? ""),
        disabled: (b as HTMLButtonElement).disabled ?? false,
        h: Math.round(b.getBoundingClientRect().height),
      })),
      closeButton: cr ? { visible: cr.width > 0 && cr.height > 0, x: Math.round(cr.left), y: Math.round(cr.top), w: Math.round(cr.width), h: Math.round(cr.height), effective: closeHit } : null,
      rect: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
      bodyScrollable: body ? body.scrollHeight > body.clientHeight + 1 : null,
      sheetOverflowX: sheet.scrollWidth > sheet.clientWidth + 1 || (body ? body.scrollWidth > body.clientWidth + 1 : false),
    };
  }, OPEN_SHEET);
}

/** X ile kapatır; kapandı mı ve odak açan düğmeye döndü mü. */
async function closeWithX(page: Page, openerLabel: string) {
  const sheet = page.locator(OPEN_SHEET).last();
  const close = sheet.getByRole("button", { name: "Kapat", exact: true });
  const xVisible = await close.isVisible().catch(() => false);
  if (xVisible) await close.click();
  else await page.keyboard.press("Escape");
  const closed = await page
    .locator(OPEN_SHEET)
    .first()
    .waitFor({ state: "detached", timeout: 5_000 })
    .then(() => true)
    .catch(() => false);
  await page.waitForTimeout(700);
  const focused = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    return el ? (el.getAttribute("aria-label") ?? el.innerText ?? el.tagName) : null;
  });
  return { xVisible, closedByX: xVisible && closed, closed, focusReturned: focused === openerLabel, focused: focused ? mask(focused).slice(0, 80) : null };
}

// --- Ayarlar ------------------------------------------------------------------------------------------------------

const CONNECTIONS = 'section[aria-labelledby="settings-ai-connections"]';

async function waitCalendarReady(page: Page) {
  await page.locator(CONNECTIONS).waitFor({ timeout: 60_000 });
  await page
    .waitForFunction(
      (selector) => {
        const section = document.querySelector(selector);
        if (!section) return false;
        return !section.querySelector('[aria-busy="true"]');
      },
      CONNECTIONS,
      { timeout: 45_000, polling: 250 },
    )
    .catch(() => undefined);
  await page.waitForTimeout(800);
}

/** Google Takvim bloğu: durum, hesap satırları (maskeli) ve düğmeler. */
async function calendarBlockFacts(page: Page) {
  return page.evaluate((selector) => {
    const section = document.querySelector<HTMLElement>(selector);
    if (!section) return { state: "bölüm yok" };
    const maskText = (value: string) => value.replace(/[^\s@<>()]+@[^\s@<>()]+/g, "<e-posta>").replace(/\s+/g, " ").trim();
    const list = section.querySelector<HTMLElement>('ul[aria-label="Bağlı Google hesapları"]');
    const rows = list ? Array.from(list.querySelectorAll<HTMLElement>(":scope > li")) : [];
    const hasConnect = Boolean(section.querySelector('button[aria-label="Bağla: Google Takvim"]'));
    const errorNotice = /Takvim bağlantısı yüklenemedi/.test(section.innerText);
    const hasGoogle = /Google Takvim/.test(section.innerText);
    const state = errorNotice ? "hata" : !hasGoogle ? "gizli (özellik kapalı?)" : rows.length === 0 && hasConnect ? "boş" : rows.length === 1 ? "1 hesap" : rows.length > 1 ? `${rows.length} hesap` : "belirsiz";
    const container = list?.parentElement ?? null;
    const block = container?.parentElement ?? section.querySelector<HTMLElement>('button[aria-label="Bağla: Google Takvim"]')?.closest("div[class]")?.parentElement ?? null;
    return {
      state,
      headDetail: maskText(block?.querySelector("p")?.textContent ?? ""),
      rows: rows.map((li) => {
        const label = li.querySelector<HTMLElement>("span");
        const lr = label?.getBoundingClientRect();
        const style = label ? getComputedStyle(label) : null;
        return {
          text: maskText(li.innerText),
          emailShown: /@/.test(label?.innerText ?? ""),
          emailLines: lr && style ? Math.round(lr.height / (parseFloat(style.lineHeight) || 20)) : null,
          emailClipped: label ? label.scrollWidth > label.clientWidth + 1 : null,
          defaultNote: /Varsayılan hesap/.test(li.innerText),
          warn: maskText(li.querySelector('[data-tone="warn"]')?.textContent ?? "") || null,
          tasksNote: /Google Görevler'e erişim yok/.test(li.innerText),
          buttons: Array.from(li.querySelectorAll<HTMLElement>("button")).map((b) => ({
            text: maskText(b.innerText),
            label: maskText(b.getAttribute("aria-label") ?? ""),
            w: Math.round(b.getBoundingClientRect().width),
            h: Math.round(b.getBoundingClientRect().height),
          })),
          rect: (() => {
            const r = li.getBoundingClientRect();
            return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
          })(),
        };
      }),
      addButton: maskText(container?.querySelector<HTMLElement>('button[aria-label="Hesap ekle: Google Takvim"]')?.innerText ?? "") || null,
      fullNote: maskText(Array.from(container?.querySelectorAll<HTMLElement>("p.lm-cap") ?? []).map((p) => p.innerText).join(" | ")) || null,
      revokeNotes: Array.from(section.querySelectorAll("a[href*='myaccount.google.com/permissions']")).length,
      displayRow: Boolean(section.querySelector(`button[aria-label="Plan ve Bugün'deki takvimleri seç"]`)),
      connectButton: hasConnect,
    };
  }, CONNECTIONS);
}

for (const [vpId, theme] of COMBOS) {
  test(`Ayarlar Google hesapları ${vpId} ${theme}`, async ({ browser }) => {
    test.setTimeout(300_000);
    const vp = VPS[vpId];
    const { context, shield, page } = await openLive(browser, vp, theme, `ayarlar-${vpId}-${theme}`);
    const log = watch(page);
    const store: Record<string, unknown> = { vp: vpId, theme };

    const connectionRead = page.waitForResponse((r) => new URL(r.url()).pathname === CALENDAR_API && r.request().method() === "GET", { timeout: 45_000 }).catch(() => null);
    await page.goto("/dashboard/settings?tab=ai", { waitUntil: "domcontentloaded" });
    await assertLoggedIn(page);
    store.introDismissed = await dismissIntro(page);
    store.connectionReadStatus = (await connectionRead)?.status() ?? "görülmedi";
    await waitCalendarReady(page);
    await assertLoggedIn(page);

    const section = page.locator(CONNECTIONS);
    await section.scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    await shot(page, "ayarlar-ekran", vp, theme);
    await shot(page, "ayarlar-baglantilar", vp, theme, { locator: section });
    await shot(page, "ayarlar-tam", vp, theme, { full: true });

    store.block = await calendarBlockFacts(page);
    // Okuma gelmediyse (ağ sorunu) yarım ölçüm iyi sonucun üstüne yazılmasın: test düşer.
    expect(store.connectionReadStatus, "Google hesapları okuması görülmedi").toBe(200);
    expect((store.block as { state: string }).state, "Google Takvim bloğu hazır değil").not.toBe("belirsiz");
    store.measure = await measureRoot(page, CONNECTIONS);

    // Panel açan düğmeler (yalnız Google Takvim bloğunda; sırayla aç → görüntüle → X ile kapat).
    const openerLabels = await section
      .locator("button[aria-haspopup='dialog']")
      .evaluateAll((buttons) => buttons.map((b) => b.getAttribute("aria-label") ?? "").filter(Boolean));
    const panels: Record<string, unknown>[] = [];
    let panelIndex = 0;
    for (const label of openerLabels) {
      if (!SAFE_OPENER.test(label) || FORBIDDEN.test(label)) continue;
      panelIndex += 1;
      const opener = section.getByRole("button", { name: label, exact: true });
      await opener.scrollIntoViewIfNeeded();
      await opener.click();
      const sheet = await waitSheet(page);
      // Takvim seçimi paneli listeyi Google'dan okur: iskelet kalkana kadar bekle.
      if (/takvimleri seç/.test(label)) {
        await sheet.locator('[role="status"]').waitFor({ state: "detached", timeout: 30_000 }).catch(() => undefined);
        await page.waitForTimeout(600);
      }
      const kind = label.split(":")[0].replace(/'/g, "").replace(/\s+/g, "-").toLocaleLowerCase("tr-TR");
      const surface = `ayarlar-panel-${panelIndex}-${kind}`;
      await shot(page, surface, vp, theme);
      const facts = await sheetFacts(page);
      const measured = await measureRoot(page, OPEN_SHEET);
      let displayGroups: unknown = null;
      if (/takvimleri seç/.test(label)) {
        displayGroups = await sheet.evaluate((el) => {
          const maskText = (value: string) => value.replace(/[^\s@<>()]+@[^\s@<>()]+/g, "<e-posta>").replace(/\s+/g, " ").trim();
          return {
            groups: Array.from(el.querySelectorAll("fieldset")).map((fs) => ({
              legendVisible: !fs.querySelector("legend")?.classList.contains("sr-only"),
              legend: maskText(fs.querySelector("legend")?.textContent ?? ""),
              calendars: fs.querySelectorAll("input[type=checkbox]").length,
              checked: fs.querySelectorAll("input[type=checkbox]:checked").length,
              note: maskText(fs.querySelector("p.lm-cap")?.textContent ?? "") || null,
            })),
            selectionNote: maskText(el.querySelector('p[aria-live="polite"]')?.textContent ?? "") || null,
            error: maskText(el.querySelector('[role="alert"]')?.textContent ?? "") || null,
            bodyText: maskText((el.querySelector(".lm-sheet-body") as HTMLElement | null)?.innerText ?? "").slice(0, 200),
          };
        });
      }
      if (facts?.bodyScrollable) {
        await page.evaluate((selector) => {
          const all = document.querySelectorAll<HTMLElement>(selector);
          const body = all[all.length - 1]?.querySelector<HTMLElement>(".lm-sheet-body");
          if (body) body.scrollTop = body.scrollHeight;
        }, OPEN_SHEET);
        await page.waitForTimeout(400);
        await shot(page, `${surface}-son`, vp, theme);
      }
      const closeResult = await closeWithX(page, label);
      panels.push({ opener: mask(label), surface, facts, measured, displayGroups, close: closeResult });
    }
    store.panels = panels;

    store.watch = await finishWatch(log);
    store.shield = { blocked: shield.blocked.map((b) => `${b.category} ${b.method} ${b.rpc ?? b.table ?? pathOnly(b.url)}`), unknownReadRpcs: [...shield.unknownReadRpcs] };
    saveData(`ayarlar__${vpId}__${theme}`, store);

    // Salt okunur: Google Takvim'e dair hiçbir yazma denenmemeli.
    expect(shield.blocked.filter((b) => b.url.includes("google-calendar")).map((b) => `${b.method} ${pathOnly(b.url)}`)).toEqual([]);
    await context.close();
  });
}

// --- Bugün ve Plan ------------------------------------------------------------------------------------------------

/** Etkinlik ayrıntı paneli: bilgi kutusu (maskeli), "Google Takvim'de aç" bağlantısının authuser'ı (değer yazılmaz). */
async function eventSheetFacts(page: Page) {
  return page.evaluate((selector) => {
    const sheets = document.querySelectorAll<HTMLElement>(selector);
    const sheet = sheets[sheets.length - 1];
    if (!sheet) return null;
    const maskText = (value: string) => value.replace(/[^\s@<>()]+@[^\s@<>()]+/g, "<e-posta>").replace(/\s+/g, " ").trim();
    const facts = Array.from(sheet.querySelectorAll("dl > div")).map((row) => {
      const dd = row.querySelector("dd");
      const sub = dd?.querySelector<HTMLElement>("[class*='factSub']");
      const label = row.querySelector("dt")?.textContent ?? "";
      const keepValue = label === "Takvim";
      return {
        label,
        // Konum gibi kişisel değerler yazılmaz; yalnız takvim adının e-posta olup olmadığı.
        value: keepValue ? maskText(dd ? Array.from(dd.childNodes).filter((n) => n !== sub).map((n) => n.textContent).join("") : "") : "(yazılmadı)",
        sub: sub ? maskText(sub.textContent ?? "") : null,
        overflowX: dd ? dd.scrollWidth > dd.clientWidth + 1 : null,
      };
    });
    const link = sheet.querySelector<HTMLAnchorElement>("a[href]");
    let authuser: string | null = null;
    if (link) {
      const value = new URL(link.href).searchParams.get("authuser");
      authuser = value === null ? null : /@/.test(value) ? "<e-posta>" : value;
    }
    return { facts, hasLink: Boolean(link), linkHost: link ? new URL(link.href).hostname : null, authuser };
  }, OPEN_SHEET);
}

async function waitEvents(page: Page, timeout = 45_000) {
  return page
    .waitForResponse((r) => new URL(r.url()).pathname === EVENTS_API && r.request().method() === "POST", { timeout })
    .then((r) => r.status())
    .catch(() => "görülmedi" as const);
}

/** Görünür etkinlik satırları (CalendarEventRow): sayı, kesilen meta, satır düğmesinin boyu. */
async function eventRows(page: Page, scope: string) {
  return page.evaluate((selector) => {
    const root = document.querySelector<HTMLElement>(selector);
    if (!root) return null;
    const rows = Array.from(root.querySelectorAll<HTMLElement>("[class*='rowLine'] > button"));
    return rows.map((button) => {
      const meta = button.querySelector<HTMLElement>("[class*='metaText']");
      const title = button.querySelector<HTMLElement>("[class*='title']");
      const r = button.getBoundingClientRect();
      return {
        h: Math.round(r.height),
        w: Math.round(r.width),
        right: Math.round(r.right),
        metaHasEmail: meta ? /@/.test(meta.textContent ?? "") : null,
        metaClipped: meta ? meta.scrollWidth > meta.clientWidth + 1 || meta.scrollHeight > meta.clientHeight + 1 : null,
        titleClipped: title ? title.scrollWidth > title.clientWidth + 1 || title.scrollHeight > title.clientHeight + 1 : null,
        now: /şu an sürüyor/.test(button.getAttribute("aria-label") ?? ""),
      };
    });
  }, scope);
}

async function openFirstEvent(page: Page, rows: Locator, vp: Vp, theme: Theme, surface: string) {
  const button = rows.first();
  await button.scrollIntoViewIfNeeded();
  const label = (await button.getAttribute("aria-label")) ?? "";
  await button.click();
  await waitSheet(page);
  await shot(page, surface, vp, theme);
  const facts = await eventSheetFacts(page);
  const sheet = await sheetFacts(page);
  const measured = await measureRoot(page, OPEN_SHEET);
  const close = await closeWithX(page, label);
  return { facts, sheet: { closeButton: sheet?.closeButton, rect: sheet?.rect, sheetOverflowX: sheet?.sheetOverflowX, buttons: sheet?.buttons.length }, measured: { smallTargets: measured?.smallTargets, clipped: measured?.clipped, overlaps: measured?.overlaps }, close };
}

for (const [vpId, theme] of COMBOS) {
  test(`Bugün Google etkinlikleri ${vpId} ${theme}`, async ({ browser }) => {
    test.setTimeout(240_000);
    const vp = VPS[vpId];
    const { context, shield, page } = await openLive(browser, vp, theme, `bugun-${vpId}-${theme}`);
    const log = watch(page);
    const store: Record<string, unknown> = { vp: vpId, theme };

    const tasksRead = page.waitForResponse((r) => r.url().includes("/rest/v1/rpc/list_tasks_in_date_range"), { timeout: 45_000 }).catch(() => null);
    const events = waitEvents(page);
    await page.goto("/dashboard/today", { waitUntil: "domcontentloaded" });
    await assertLoggedIn(page);
    store.tasksReadStatus = (await tasksRead)?.status() ?? "görülmedi";
    store.eventsStatus = await events;
    store.introDismissed = await dismissIntro(page);
    await page.waitForTimeout(2000);
    await assertLoggedIn(page);
    expect(store.tasksReadStatus, "görev okuması görülmedi").toBe(200);
    expect(store.eventsStatus, "takvim etkinlikleri okuması görülmedi").toBe(200);

    await shot(page, "bugun-ekran", vp, theme);
    await shot(page, "bugun-tam", vp, theme, { full: true });
    const section = page.locator('section[aria-label="Bugün takvimde"]');
    store.sectionVisible = await section.isVisible().catch(() => false);
    if (store.sectionVisible) {
      await section.scrollIntoViewIfNeeded();
      await page.waitForTimeout(400);
      await shot(page, "bugun-takvimde", vp, theme, { locator: section });
      store.rows = await eventRows(page, 'section[aria-label="Bugün takvimde"]');
      store.measure = await measureRoot(page, 'section[aria-label="Bugün takvimde"]');
      store.firstEvent = await openFirstEvent(page, section.locator("[class*='rowLine'] > button"), vp, theme, "bugun-etkinlik-paneli");
    }
    store.docOverflowX = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    store.watch = await finishWatch(log);
    store.shield = { blocked: shield.blocked.map((b) => `${b.category} ${b.method} ${b.rpc ?? b.table ?? pathOnly(b.url)}`), unknownReadRpcs: [...shield.unknownReadRpcs] };
    saveData(`bugun__${vpId}__${theme}`, store);
    await context.close();
  });
}

const AGENDA = "#plan-agenda-title";

async function agendaSelector(page: Page) {
  // Ajanda başlığının en yakın section atası.
  return page.evaluate((selector) => {
    const title = document.querySelector(selector);
    const section = title?.closest("section");
    if (!section) return null;
    section.setAttribute("data-audit-agenda", "1");
    return 'section[data-audit-agenda="1"]';
  }, AGENDA);
}

async function waitPlanReady(page: Page) {
  await page.locator(AGENDA).waitFor({ timeout: 60_000 });
  await page.waitForFunction(() => !document.querySelector('main[aria-busy="true"]'), undefined, { timeout: 60_000 }).catch(() => undefined);
  await page.waitForTimeout(1500);
}

for (const [vpId, theme] of COMBOS) {
  test(`Plan Google etkinlikleri ${vpId} ${theme}`, async ({ browser }) => {
    test.setTimeout(300_000);
    const vp = VPS[vpId];
    const { context, shield, page } = await openLive(browser, vp, theme, `plan-${vpId}-${theme}`);
    const log = watch(page);
    const store: Record<string, unknown> = { vp: vpId, theme };

    const events = waitEvents(page);
    await page.goto("/dashboard/plan", { waitUntil: "domcontentloaded" });
    await assertLoggedIn(page);
    store.introDismissed = await dismissIntro(page);
    await waitPlanReady(page);
    store.eventsStatus = await events;
    await page.waitForTimeout(1000);
    await assertLoggedIn(page);
    expect(store.eventsStatus, "takvim etkinlikleri okuması görülmedi").toBe(200);

    await shot(page, "plan-ekran", vp, theme);
    await shot(page, "plan-tam", vp, theme, { full: true });

    let agenda = await agendaSelector(page);
    let rows = agenda ? await eventRows(page, agenda) : null;
    store.todayRows = rows;

    // Bugün etkinlik yoksa: okunan aralıkta etkinliği olan ilk güne (bugünden sonra; yoksa önce) git.
    if (!rows || rows.length === 0) {
      await Promise.allSettled(log.pending);
      const summary = log.events.at(-1) as { perDate?: Record<string, number> } | undefined;
      const today = await page.evaluate(() => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date()));
      const dates = Object.keys(summary?.perDate ?? {}).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
      const target = dates.find((d) => d >= today) ?? dates.at(-1);
      store.jumpedTo = target ?? null;
      if (target) {
        const radio = page.locator(`[role="radio"][data-day="${target}"]`).filter({ visible: true }).first();
        if (await radio.count()) {
          const box = await radio.boundingBox();
          await radio.click(box ? { position: { x: box.width / 2, y: Math.min(14, box.height / 2) } } : undefined);
        } else {
          await page.goto(`/dashboard/plan?date=${target}`, { waitUntil: "domcontentloaded" });
          await waitPlanReady(page);
        }
        await page.waitForTimeout(1200);
        await shot(page, "plan-etkinlikli-gun", vp, theme);
        agenda = await agendaSelector(page);
        rows = agenda ? await eventRows(page, agenda) : null;
        store.jumpedRows = rows;
      }
    }

    if (agenda && rows && rows.length > 0) {
      const agendaLocator = page.locator(agenda);
      await agendaLocator.scrollIntoViewIfNeeded();
      await page.waitForTimeout(400);
      await shot(page, "plan-ajanda", vp, theme, { locator: agendaLocator });
      store.agendaMeasure = await measureRoot(page, agenda);
      store.firstEvent = await openFirstEvent(page, agendaLocator.locator("[class*='rowLine'] > button"), vp, theme, "plan-etkinlik-paneli");
    }

    // Yeniden bağlanma notu (bir hesap yenilenmeliyse ajandanın altında).
    const note = page.locator("main a", { hasText: /^Ayarlar$/ }).first();
    store.reauthNote = (await note.isVisible().catch(() => false))
      ? await note.evaluate((a) => (a.closest("p")?.textContent ?? "").replace(/[^\s@<>()]+@[^\s@<>()]+/g, "<e-posta>"))
      : null;
    store.docOverflowX = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    store.watch = await finishWatch(log);
    store.shield = { blocked: shield.blocked.map((b) => `${b.category} ${b.method} ${b.rpc ?? b.table ?? pathOnly(b.url)}`), unknownReadRpcs: [...shield.unknownReadRpcs] };
    saveData(`plan__${vpId}__${theme}`, store);
    await context.close();
  });
}
