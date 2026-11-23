// UI denetiminden sonra onaylanan üç karar, önce/sonra: (1) telefonda panel başlığında X kapatma düğmesi (S-8, A-6,
// N-05'in kapatma yolu), (2) toast sayfa sonundaki son satırı örtmez (P-16, Plan'da görüldü, kabuk geneli),
// (3) --ink2 ikincil yazı rengi normal boyutlu yazıda 4,5:1 (B-5'in kalanı; sayfa zemini ve cam yüzeyler).
// Görüntüler `.claude/arastirma/ui-denetim/sonra2/kabuk/<ad>__<faz>.png`, ölçümler aynı yerde `_olcum/`.
// Yazma yok: görev ve takvim okumaları sentetik (plan/plan-data.ts), Asistan geçmişi sahte (asistan/fake-data.ts),
// /api/ai ve /api/nutrition hiç gerçek uca gitmez; yazmalar kalkanda yutulur.
// Koşu (apps/web içinden, yerel sunucu açıkken):
//   $env:LIVE_BASE_URL="http://localhost:3001"; $env:KARAR_FAZ="once"   # ya da "sonra"
//   npx playwright test --config tests/live/playwright.config.ts tests/live/audit/ilerleme-kabuk/90-kararlar.spec.ts --workers 3
// Filtre: KARAR_ONLY="panel,toast,kontrast"

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BrowserContext, Locator, Page } from "@playwright/test";
import sharp from "sharp";
import { test } from "../../fixtures.ts";
import { repoRoot } from "../../paths.ts";
import { FAKE_THREAD_ID, fakeHistory } from "../asistan/fake-data.ts";
import { TODAY, installData } from "../plan/plan-data.ts";
import { auditContext, vp, type Theme } from "./helpers.ts";

test.describe.configure({ mode: "parallel", timeout: 420_000 });

const PHASE = process.env.KARAR_FAZ === "sonra" ? "sonra" : "once";
const ONLY = (process.env.KARAR_ONLY || "").split(",").filter(Boolean);
const OUT = join(repoRoot(), ".claude", "arastirma", "ui-denetim", "sonra2", "kabuk");
const MEASURE = join(OUT, "_olcum");
const CLOCK = new Date(`${TODAY}T19:30:00+03:00`);
const OPEN_SHEET = 'section[role="dialog"].lm-sheet[data-state="open"]';

const want = (part: string) => ONLY.length === 0 || ONLY.includes(part);

function save(name: string, data: unknown) {
  mkdirSync(MEASURE, { recursive: true });
  writeFileSync(join(MEASURE, `${name}__${PHASE}.json`), JSON.stringify(data, null, 2));
}

async function snap(page: Page, name: string, mask: Locator[] = []) {
  mkdirSync(OUT, { recursive: true });
  // Next geliştirme rozeti (sol alt) görüntüye girmesin.
  await page
    .evaluate(() => document.querySelectorAll("nextjs-portal").forEach((el) => ((el as HTMLElement).style.display = "none")))
    .catch(() => undefined);
  const path = join(OUT, `${name}__${PHASE}.png`);
  await page.screenshot({ path, scale: "css", animations: "disabled", caret: "hide", mask, maskColor: "#ff00ff" });
  return path;
}

/** /api/ai ve /api/nutrition: okuma uçlarına boş sahte cevap, geri kalan her istek 503 (model çağrısı yok). */
async function guardModelRoutes(context: BrowserContext) {
  await context.route(
    (url) => url.pathname.startsWith("/api/ai/") || url.pathname.startsWith("/api/nutrition/"),
    (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const json = (status: number, body: unknown) =>
        route.fulfill({ status, contentType: "application/json; charset=utf-8", body: JSON.stringify(body) });
      if (request.method() === "GET") {
        if (path === "/api/ai/chat") return json(200, { threadId: null, threads: [], messages: [] });
        if (path === "/api/ai/usage") {
          return json(200, { usage: { limit: 5, used: 0, remaining: 5, resetsAt: new Date(Date.now() + 6 * 3_600_000).toISOString() } });
        }
        if (path === "/api/ai/memory") return json(200, { memory: { content: "", version: 1, sections: [], enabled: true } });
      }
      return json(503, { error: "audit_guard" });
    },
  );
}

async function open(browser: Parameters<typeof auditContext>[0], key: string, theme: Theme, label: string, opts: { history?: boolean } = {}) {
  const { context, shield, page } = await auditContext(browser, vp(key), { theme, label: `kararlar ${label} ${key} ${theme}` });
  await guardModelRoutes(context);
  await installData(context, { tasks: "synthetic", calendar: "synthetic" });
  if (opts.history) {
    const history = fakeHistory(FAKE_THREAD_ID);
    await context.route(
      (url) => url.pathname === "/api/ai/chat",
      (route) => {
        if (route.request().method() !== "GET") return route.fallback();
        const answer = history(new URL(route.request().url()));
        return route.fulfill({ status: 200, contentType: "application/json; charset=utf-8", body: JSON.stringify(answer.body) });
      },
    );
  }
  await page.clock.setFixedTime(CLOCK);
  page.setDefaultTimeout(20_000);
  return { context, shield, page };
}

/** Sayfa oturması: networkidle bu hedefte hiç oluşmaz (AI_QA_PLAYWRIGHT.md); yükleme, yazı tipi ve yükleme iskeletleri. */
async function settle(page: Page, ms = 1500) {
  await page.waitForLoadState("load", { timeout: 15_000 }).catch(() => undefined);
  await page.evaluate(() => document.fonts?.ready).catch(() => undefined);
  await page
    .waitForFunction(() => !document.querySelector('main[aria-busy="true"]'), undefined, { timeout: 20_000 })
    .catch(() => undefined);
  await page.waitForTimeout(ms);
}

async function waitSheet(page: Page) {
  await page.locator(OPEN_SHEET).last().waitFor({ state: "visible", timeout: 12_000 });
  await page.waitForTimeout(900);
}

async function clickDay(page: Page, dateKey: string) {
  const day = page.locator(`[role="radio"][data-day="${dateKey}"]`).filter({ visible: true }).first();
  const box = await day.boundingBox();
  await day.click(box ? { position: { x: box.width / 2, y: Math.min(14, box.height / 2) } } : undefined);
  await page.waitForTimeout(700);
}

// --- 1. Panel başlığı ve X -----------------------------------------------------------------------------------------

/** Açık panelin başlık bölgesi: başlık satırı, X (görünürlük, ad, etkin vuruş alanı), tutamaç, ek öğeler, çakışma. */
async function sheetHeader(page: Page) {
  return page.evaluate((selector) => {
    const sheets = document.querySelectorAll<HTMLElement>(selector);
    const sheet = sheets[sheets.length - 1];
    if (!sheet) return null;
    const round = (n: number) => Math.round(n * 10) / 10;
    const rect = (el: Element | null | undefined) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return null;
      return { x: round(r.left), y: round(r.top), w: round(r.width), h: round(r.height), right: round(r.right), bottom: round(r.bottom) };
    };
    const title = sheet.querySelector<HTMLElement>(".lm-sheet-title");
    const row = title?.parentElement ?? null;
    const close = sheet.querySelector<HTMLElement>(".lm-sheet-close");
    const handle = sheet.querySelector<HTMLElement>(".lm-sheet-handle");
    const closeBox = rect(close);
    let hit: { w: number; h: number } | null = null;
    let topEdgeHitsClose: boolean | null = null;
    if (close && closeBox) {
      const b = close.getBoundingClientRect();
      const cx = b.left + b.width / 2;
      const cy = b.top + b.height / 2;
      const hits = (x: number, y: number) => {
        const el = document.elementFromPoint(x, y);
        return Boolean(el && (el === close || close.contains(el)));
      };
      let l = 0;
      while (l < 40 && hits(cx - l - 1, cy)) l += 1;
      let r = 0;
      while (r < 40 && hits(cx + r + 1, cy)) r += 1;
      let u = 0;
      while (u < 40 && hits(cx, cy - u - 1)) u += 1;
      let d = 0;
      while (d < 40 && hits(cx, cy + d + 1)) d += 1;
      hit = { w: l + r + 1, h: u + d + 1 };
      // Tutamacın vuruş alanı başlık satırının üst şeridine biner: X'in üst kenarında dokunuş X'e mi gidiyor?
      topEdgeHitsClose = hits(cx, b.top + 2);
    }
    const lineHeight = title ? parseFloat(getComputedStyle(title).lineHeight) : 0;
    const extras = row
      ? Array.from(row.children)
          .filter((el) => el !== title && el !== close && el.getBoundingClientRect().width > 0)
          .map((el) => ({ text: ((el as HTMLElement).innerText || el.getAttribute("aria-label") || "").trim().slice(0, 30), box: rect(el) }))
      : [];
    const overlaps = closeBox
      ? extras
          .filter((extra) => extra.box && extra.box.right > closeBox.x + 0.5 && extra.box.x < closeBox.right - 0.5 && extra.box.bottom > closeBox.y && extra.box.y < closeBox.bottom)
          .map((extra) => extra.text)
      : [];
    const titleBox = rect(title);
    return {
      vw: window.innerWidth,
      name: sheet.getAttribute("aria-label") || title?.innerText.trim().slice(0, 40),
      sheet: rect(sheet),
      head: rect(sheet.querySelector(".lm-sheet-head")),
      row: rect(row),
      title: titleBox ? { ...titleBox, lines: lineHeight ? Math.round(titleBox.h / lineHeight) : null } : null,
      close: closeBox
        ? {
            box: closeBox,
            name: close?.getAttribute("aria-label"),
            hit,
            topEdgeHitsClose,
            rightInset: round(sheet.getBoundingClientRect().right - closeBox.right),
            gapToTitle: titleBox ? round(closeBox.x - titleBox.right) : null,
          }
        : null,
      closeDisplay: close ? getComputedStyle(close).display : null,
      handle: handle ? { box: rect(handle), tabIndex: handle.tabIndex, ariaHidden: handle.getAttribute("aria-hidden"), label: handle.getAttribute("aria-label") } : null,
      extras,
      closeOverlapsExtras: overlaps,
      bodyTop: rect(sheet.querySelector(".lm-sheet-body"))?.y ?? null,
      focusables: Array.from(sheet.querySelectorAll<HTMLElement>("button, a[href], input, textarea, select, [tabindex]"))
        .filter((el) => el.tabIndex >= 0 && el.getBoundingClientRect().width > 0)
        .slice(0, 3)
        .map((el) => el.getAttribute("aria-label") || el.innerText.trim().slice(0, 24) || el.tagName.toLowerCase()),
    };
  }, OPEN_SHEET);
}

/** X'e dokunur (telefonda tap): panel kapanıyor mu, odak nereye dönüyor. */
async function closeWithX(page: Page, touch: boolean) {
  const sheet = page.locator(OPEN_SHEET).last();
  const x = sheet.getByRole("button", { name: "Kapat", exact: true });
  if (!(await x.isVisible().catch(() => false))) return { visible: false, closed: false };
  if (touch) await x.tap();
  else await x.click();
  await page.waitForTimeout(900);
  const closed = (await page.locator(OPEN_SHEET).count()) === 0;
  // Odağın döndüğü öğenin adı; profil satırının adındaki e-posta ölçüme yazılmaz.
  const focus = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    const name = el ? el.getAttribute("aria-label") || el.innerText?.trim().slice(0, 30) || el.tagName.toLowerCase() : null;
    return name ? name.replace(/[^\s@,]+@[^\s@,]+/g, "<e-posta>").replace(/^[^,]+, <e-posta>/, "<ad>, <e-posta>") : null;
  });
  return { visible: true, closed, focusAfter: focus };
}

/** Tutamaçtan aşağı sürükleme (işaretçi olayları): panel kapanıyor mu. */
async function dragHandle(page: Page) {
  const handle = page.locator(OPEN_SHEET).last().locator(".lm-sheet-handle");
  const box = await handle.boundingBox();
  if (!box) return { dragged: false, closed: false };
  const x = box.x + box.width / 2;
  const y = box.y + 12;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let step = 1; step <= 8; step += 1) {
    await page.mouse.move(x, y + step * 20);
    await page.waitForTimeout(16);
  }
  await page.mouse.up();
  await page.waitForTimeout(900);
  return { dragged: true, closed: (await page.locator(OPEN_SHEET).count()) === 0 };
}

const PANEL_CELLS: Array<[string, Theme]> = [
  ["360", "acik"],
  ["360", "koyu"],
  ["393", "acik"],
  ["393", "koyu"],
];

for (const [key, theme] of PANEL_CELLS) {
  test(`panel X ${key} ${theme}`, async ({ browser }) => {
    test.skip(!want("panel"), "KARAR_ONLY");
    const report: Record<string, unknown> = {};
    const notes: string[] = [];
    const step = async (name: string, run: () => Promise<void>) => {
      try {
        await run();
      } catch (error) {
        notes.push(`HATA ${name}: ${(error as Error).message.split("\n")[0]}`);
      }
    };
    const touch = true;

    {
      const { context, page } = await open(browser, key, theme, "panel");
      // Bugün: üst bardaki "+" → Görev ekle.
      await step("gorev-ekle", async () => {
        await page.goto("/dashboard/today", { waitUntil: "domcontentloaded" });
        await settle(page);
        await page.locator('header[aria-label="Üst bar"]').getByRole("button", { name: "Görev ekle" }).click();
        await waitSheet(page);
        await snap(page, `panel-gorev-ekle__${key}__${theme}`);
        report.gorevEkle = await sheetHeader(page);
        report.gorevEkleKapat = await closeWithX(page, touch);
        if (!(report.gorevEkleKapat as { closed: boolean }).closed) await page.keyboard.press("Escape");
        await page.waitForTimeout(600);
      });
      // Çekme hareketi hâlâ kapatıyor mu (yalnız bir hücrede).
      if (key === "393" && theme === "acik") {
        await step("surukle", async () => {
          await page.locator('header[aria-label="Üst bar"]').getByRole("button", { name: "Görev ekle" }).click();
          await waitSheet(page);
          report.surukle = await dragHandle(page);
          if (!(report.surukle as { closed: boolean }).closed) await page.keyboard.press("Escape");
          await page.waitForTimeout(600);
        });
      }
      // Plan: tamamlanmış görevin detayı (başlıkta "Tamamlandı" çipi + X).
      await step("gorev-detay", async () => {
        await page.goto("/dashboard/plan", { waitUntil: "domcontentloaded" });
        await settle(page);
        await page.getByRole("button", { name: "Hafta", exact: true }).click();
        await clickDay(page, TODAY);
        const row = page.getByRole("button", { name: /Annemle görüntülü görüşme.*Ayrıntıları aç/ }).filter({ visible: true }).first();
        await row.scrollIntoViewIfNeeded();
        await row.click();
        await waitSheet(page);
        await snap(page, `panel-gorev-detay__${key}__${theme}`);
        report.gorevDetay = await sheetHeader(page);
        report.gorevDetayKapat = await closeWithX(page, touch);
        if (!(report.gorevDetayKapat as { closed: boolean }).closed) await page.keyboard.press("Escape");
      });
      // Beslenme: üst bardaki "+" → Öğün ekle.
      await step("ogun-ekle", async () => {
        await page.goto("/dashboard/nutrition", { waitUntil: "domcontentloaded" });
        await page.locator("#nutrition-title").waitFor({ state: "visible", timeout: 30_000 });
        await settle(page, 1800);
        await page.locator('header[aria-label="Üst bar"]').getByRole("button", { name: "Öğün ekle" }).click();
        await waitSheet(page);
        await snap(page, `panel-ogun-ekle__${key}__${theme}`);
        report.ogunEkle = await sheetHeader(page);
        report.ogunEkleKapat = await closeWithX(page, touch);
        if (!(report.ogunEkleKapat as { closed: boolean }).closed) await page.keyboard.press("Escape");
      });
      // Ayarlar: profil paneli (kişisel alanlar maskelenir).
      await step("profil", async () => {
        await page.goto("/dashboard/settings", { waitUntil: "domcontentloaded" });
        await settle(page);
        await page.getByRole("button", { name: /profili düzenle$/ }).click();
        await waitSheet(page);
        // Kişisel veriler (ad, e-posta, doğum günü) görüntüye girmez: panelin gövdesi ve sayfadaki profil satırı
        // maskelenir; ölçülen başlık bölgesi açık kalır.
        const sheet = page.locator(OPEN_SHEET).last();
        await snap(page, `panel-profil__${key}__${theme}`, [
          sheet.locator(".lm-sheet-body"),
          page.getByRole("button", { name: /profili düzenle$/ }),
        ]);
        report.profil = await sheetHeader(page);
        report.profilKapat = await closeWithX(page, touch);
        if (!(report.profilKapat as { closed: boolean }).closed) await page.keyboard.press("Escape");
      });
      await context.close();
    }

    // Asistan: geçmiş panelinde başlık satırında "Yeni sohbet" de var.
    await step("gecmis", async () => {
      const { context, page } = await open(browser, key, theme, "gecmis", { history: true });
      try {
        await page.goto("/dashboard/companion", { waitUntil: "domcontentloaded" });
        await settle(page, 1800);
        await page.locator('button[aria-label="Sohbet geçmişini aç"]').click();
        await waitSheet(page);
        await snap(page, `panel-gecmis__${key}__${theme}`);
        report.gecmis = await sheetHeader(page);
        report.gecmisKapat = await closeWithX(page, touch);
      } finally {
        await context.close();
      }
    });

    report.notes = notes;
    save(`panel__${key}__${theme}`, report);
  });
}

// --- 2. Toast ve sayfa sonu -----------------------------------------------------------------------------------------

/** Toast, son ajanda satırı ve kabuk payları. */
async function toastGeometry(page: Page) {
  return page.evaluate(() => {
    const round = (n: number) => Math.round(n * 10) / 10;
    const toast = document.querySelector<HTMLElement>('.lm-toast[data-state="open"]');
    const tr = toast?.getBoundingClientRect();
    const rowButton = Array.from(document.querySelectorAll<HTMLElement>("main button")).find(
      (el) => /Yarının çantasını hazırla/.test(el.getAttribute("aria-label") || el.innerText) && el.getBoundingClientRect().width > 0,
    );
    const row = rowButton?.closest("li") ?? rowButton ?? null;
    const rr = row?.getBoundingClientRect();
    const nav = document.querySelector('nav[aria-label="Ana menü"]')?.getBoundingClientRect();
    // Kabuğun içerik kabı: <main> → .page → .content.
    const content = document.querySelector("main")?.parentElement?.parentElement ?? null;
    const de = document.documentElement;
    const visibleAboveToast = rr && tr ? round(Math.max(0, Math.min(rr.bottom, tr.top) - rr.top)) : null;
    return {
      vh: window.innerHeight,
      scrollY: round(window.scrollY),
      maxScroll: round(de.scrollHeight - window.innerHeight),
      toast: tr ? { top: round(tr.top), bottom: round(tr.bottom), left: round(tr.left), right: round(tr.right), h: round(tr.height) } : null,
      lastRow: rr ? { top: round(rr.top), bottom: round(rr.bottom), h: round(rr.height) } : null,
      lastRowCoveredPx: rr && tr && tr.left < rr.right && tr.right > rr.left ? round(Math.max(0, rr.bottom - tr.top)) : 0,
      lastRowVisibleAboveToast: visibleAboveToast,
      navTop: nav ? round(nav.top) : null,
      lastRowToNav: rr && nav ? round(nav.top - rr.bottom) : null,
      contentPaddingBottom: content ? getComputedStyle(content).paddingBottom : null,
      contentAfterHeight: content ? getComputedStyle(content, "::after").height : null,
      htmlToastOpen: de.dataset.toastOpen ?? null,
      reserveVar: de.style.getPropertyValue("--lm-toast-reserve") || null,
    };
  });
}

const TOAST_CELLS: Array<[string, Theme]> = [
  ["360", "acik"],
  ["393", "acik"],
  ["393", "koyu"],
  ["360", "koyu"],
  ["1280", "acik"],
];

for (const [key, theme] of TOAST_CELLS) {
  test(`toast ${key} ${theme}`, async ({ browser }) => {
    test.skip(!want("toast"), "KARAR_ONLY");
    const { context, page } = await open(browser, key, theme, "toast");
    const report: Record<string, unknown> = {};
    try {
      await page.goto("/dashboard/plan", { waitUntil: "domcontentloaded" });
      await settle(page);
      await page.getByRole("button", { name: "Hafta", exact: true }).click();
      await clickDay(page, TODAY);
      await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" as ScrollBehavior }));
      await page.waitForTimeout(600);
      report.before = await toastGeometry(page);
      await snap(page, `toast-plan-once-tikla__${key}__${theme}`);
      await page.getByRole("button", { name: "Çamaşırları katla: tamamla" }).filter({ visible: true }).first().click();
      // Toast yayı (620 ms) ve varsa yumuşak kaydırma bitsin.
      await page.waitForTimeout(1400);
      report.open = await toastGeometry(page);
      await snap(page, `toast-plan-son__${key}__${theme}`);
      // Toast kapanınca (düğmeli 10 sn) sayfa nereye oturuyor.
      await page.locator('.lm-toast[data-state="open"]').waitFor({ state: "detached", timeout: 15_000 }).catch(() => undefined);
      await page.waitForFunction(() => !document.querySelector('.lm-toast[data-state="open"]'), undefined, { timeout: 15_000 }).catch(() => undefined);
      await page.waitForTimeout(900);
      report.closed = await toastGeometry(page);
      await snap(page, `toast-plan-kapandi__${key}__${theme}`);
    } finally {
      save(`toast__${key}__${theme}`, report);
      await context.close();
    }
  });
}

// --- 3. --ink2 kontrastı ---------------------------------------------------------------------------------------------

const ALPHAS = Array.from({ length: 27 }, (_, i) => Math.round((0.6 + i * 0.01) * 100) / 100);

const lin = (v: number) => {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
};
const lum = (r: number, g: number, b: number) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/**
 * Görünen --ink2 metinlerini bulur, yalnız onların yazısını saydam yapıp ekranı çeker (gerçek zemin: cam, aurora,
 * renkli yüzey), sonra her piksel için yazı rengini (mürekkep × alfa + zemin) hesaplayıp kontrastı ölçer.
 * Sonuç: eleman başına güncel alfa ile %5 dilim kontrast ve 4,5:1 için gereken en düşük alfa.
 */
async function ink2Scan(page: Page, scope: string | null, animations: "disabled" | "allow" = "disabled") {
  const probe = await page.evaluate(
    ({ scopeSelector }) => {
      const make = (color: string) => {
        const span = document.createElement("span");
        span.style.color = color;
        document.body.appendChild(span);
        const value = getComputedStyle(span).color;
        span.remove();
        return value;
      };
      const ink = make("var(--ink)");
      const forms = new Set([make("var(--ink2)"), make("color-mix(in srgb, var(--ink2) 100%, transparent)")]);
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const roots = scopeSelector ? Array.from(document.querySelectorAll(scopeSelector)) : [document.body];
      const root = roots[roots.length - 1] ?? document.body;
      const items: Array<{
        id: number;
        text: string;
        fontSize: number;
        weight: number;
        opacity: number;
        surface: string;
        rects: Array<{ x: number; y: number; w: number; h: number }>;
      }> = [];
      let id = 0;
      for (const el of Array.from(root.querySelectorAll<HTMLElement>("*"))) {
        const cs = getComputedStyle(el);
        if (!forms.has(cs.color)) continue;
        if (el.closest(".sr-only, [aria-hidden='true'], [inert], [disabled], [aria-disabled='true']")) continue;
        const textNodes = Array.from(el.childNodes).filter((n) => n.nodeType === Node.TEXT_NODE && (n.textContent || "").trim().length > 0);
        if (!textNodes.length) continue;
        let opacity = 1;
        let hidden = false;
        for (let node: HTMLElement | null = el; node; node = node.parentElement) {
          const ncs = getComputedStyle(node);
          opacity *= Number(ncs.opacity);
          if (ncs.visibility === "hidden" || ncs.display === "none") hidden = true;
        }
        if (hidden || opacity < 0.05) continue;
        const rects: Array<{ x: number; y: number; w: number; h: number }> = [];
        for (const node of textNodes) {
          const range = document.createRange();
          range.selectNodeContents(node);
          for (const r of Array.from(range.getClientRects())) {
            if (r.width < 3 || r.height < 6) continue;
            if (r.top < 0 || r.left < 0 || r.bottom > vh || r.right > vw) continue;
            // Kısmen de olsa başka katmanın (sabit bar/nav/solma bandı, yapışkan şerit, panel) altında kalan satır
            // sayılmaz: ortası, iki ucu, üst ve alt kenarı öğenin kendisine düşmeli.
            const points = [
              [r.left + r.width / 2, r.top + r.height / 2],
              [r.left + 1, r.top + r.height / 2],
              [r.right - 1, r.top + r.height / 2],
              [r.left + r.width / 2, r.top + 1],
              [r.left + r.width / 2, r.bottom - 1],
            ];
            const covered = points.some(([px, py]) => {
              const hit = document.elementFromPoint(px, py);
              return !hit || !(hit === el || el.contains(hit) || hit.contains(el));
            });
            if (covered) continue;
            rects.push({ x: r.left, y: r.top, w: r.width, h: r.height });
          }
        }
        if (!rects.length) continue;
        const surfaceEl = el.closest(".lm-sheet, .lm-toast, .glass-card, .glass-control, .glass-tint, [class*='card'], [class*='Card']");
        const surface = surfaceEl
          ? surfaceEl.classList.contains("lm-sheet")
            ? "panel"
            : surfaceEl.classList.contains("glass-card")
              ? "cam-kart"
              : surfaceEl.classList.contains("glass-control")
                ? "cam-kontrol"
                : surfaceEl.classList.contains("glass-tint")
                  ? "tint"
                  : "kart"
          : "sayfa-zemini";
        el.setAttribute("data-ink2-probe", String(id));
        items.push({
          id,
          text: (el.innerText || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 48),
          fontSize: parseFloat(cs.fontSize),
          weight: Number(cs.fontWeight) || 400,
          opacity: Math.round(opacity * 1000) / 1000,
          surface,
          rects,
        });
        id += 1;
      }
      const style = document.createElement("style");
      style.id = "ink2-probe-style";
      style.textContent =
        "[data-ink2-probe]{color:transparent!important;-webkit-text-fill-color:transparent!important;text-decoration-color:transparent!important;text-shadow:none!important}";
      document.head.appendChild(style);
      return { ink, ink2: Array.from(forms)[0], items, dpr: window.devicePixelRatio };
    },
    { scopeSelector: scope },
  );
  await page.waitForTimeout(120);
  const png = await page.screenshot({ animations, caret: "hide", scale: "device" });
  await page.evaluate(() => {
    document.getElementById("ink2-probe-style")?.remove();
    document.querySelectorAll("[data-ink2-probe]").forEach((el) => el.removeAttribute("data-ink2-probe"));
  });

  const inkRgb = (probe.ink.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
  const ink2Parts = (probe.ink2.match(/[\d.]+/g) ?? []).map(Number);
  // "rgba(r, g, b, a)" ya da color-mix'in "color(srgb r g b / a)" biçimi.
  const currentAlpha = ink2Parts.length >= 4 ? ink2Parts[3] : 1;
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const results = probe.items.map((item) => {
    const pixels: number[][] = [];
    for (const r of item.rects) {
      const x0 = Math.max(0, Math.floor(r.x * probe.dpr));
      const y0 = Math.max(0, Math.floor(r.y * probe.dpr));
      const x1 = Math.min(info.width, Math.ceil((r.x + r.w) * probe.dpr));
      const y1 = Math.min(info.height, Math.ceil((r.y + r.h) * probe.dpr));
      for (let y = y0; y < y1; y += 1) {
        for (let x = x0; x < x1; x += 1) {
          const i = (y * info.width + x) * info.channels;
          pixels.push([data[i], data[i + 1], data[i + 2]]);
        }
      }
    }
    const p05 = (alpha: number) => {
      const a = alpha * item.opacity;
      const values = pixels.map(([r, g, b]) => {
        const t = [a * inkRgb[0] + (1 - a) * r, a * inkRgb[1] + (1 - a) * g, a * inkRgb[2] + (1 - a) * b];
        return ratio(lum(t[0], t[1], t[2]), lum(r, g, b));
      });
      values.sort((x, y) => x - y);
      return { p05: values[Math.floor(values.length * 0.05)] ?? 0, min: values[0] ?? 0 };
    };
    const now = p05(currentAlpha);
    const needed = ALPHAS.find((alpha) => p05(alpha).p05 >= 4.5) ?? null;
    const large = item.fontSize >= 24 || (item.fontSize >= 18.66 && item.weight >= 700);
    // Zemin: piksellerin ortancası (rapor için).
    const sortedL = pixels.map(([r, g, b]) => [lum(r, g, b), r, g, b]).sort((x, y) => x[0] - y[0]);
    const mid = sortedL[Math.floor(sortedL.length / 2)] ?? [0, 0, 0, 0];
    return {
      text: item.text,
      fontSize: item.fontSize,
      weight: item.weight,
      opacity: item.opacity,
      surface: item.surface,
      large,
      bgMedian: `rgb(${mid[1]},${mid[2]},${mid[3]})`,
      contrastNow: Math.round(now.p05 * 100) / 100,
      contrastNowMin: Math.round(now.min * 100) / 100,
      neededAlpha: needed,
    };
  });
  return { ink: probe.ink, ink2: probe.ink2, currentAlpha, results };
}

/**
 * Yalnız aurora (sayfa zemini) görünürken: içerik bandındaki (üst kabuk payı ile alt solma bandı arası) her piksel için
 * zemine doğrudan yazılan --ink2'nin 4,5:1 için gereken alfası; ayrıca cam kart (%70 beyaz/koyu dolgu) üstünde.
 */
async function auroraScan(page: Page) {
  const style = await page.addStyleTag({
    content: "body *{visibility:hidden!important} .lm-aurora,.lm-aurora *{visibility:visible!important}",
  });
  await page.waitForTimeout(200);
  const meta = await page.evaluate(() => {
    const make = (color: string) => {
      const span = document.createElement("span");
      span.style.color = color;
      document.body.appendChild(span);
      const value = getComputedStyle(span).color;
      span.remove();
      return value;
    };
    return { ink: make("var(--ink)"), ink2: make("var(--ink2)"), dpr: window.devicePixelRatio, vw: window.innerWidth, vh: window.innerHeight };
  });
  const png = await page.screenshot({ animations: "disabled", scale: "css" });
  await style.evaluate((node) => (node as Element).remove());
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const ink = (meta.ink.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
  const top = meta.vw < 1024 ? 76 : 0;
  const bottom = meta.vw < 1024 ? meta.vh - 116 : meta.vh;
  const dark = lum(ink[0], ink[1], ink[2]) > 0.5;
  // Kart dolgusu: açıkta beyaz %70 (gradyanın alt ucu), koyuda rgba(24,27,52,.70) (koyu kartın alt ucu).
  const card = dark ? { rgb: [24, 27, 52], a: 0.7 } : { rgb: [255, 255, 255], a: 0.7 };
  const neededFor = (bg: number[]) => {
    for (const alpha of ALPHAS) {
      const t = [0, 1, 2].map((c) => alpha * ink[c] + (1 - alpha) * bg[c]);
      if (ratio(lum(t[0], t[1], t[2]), lum(bg[0], bg[1], bg[2])) >= 4.5) return alpha;
    }
    return 1;
  };
  let worstDirect = { alpha: 0, bg: [0, 0, 0], x: 0, y: 0 };
  let worstCard = { alpha: 0, bg: [0, 0, 0], x: 0, y: 0 };
  const directHist = new Map<number, number>();
  for (let y = top; y < bottom; y += 2) {
    for (let x = 0; x < info.width; x += 2) {
      const i = (y * info.width + x) * info.channels;
      const bg = [data[i], data[i + 1], data[i + 2]];
      const a = neededFor(bg);
      directHist.set(a, (directHist.get(a) ?? 0) + 1);
      if (a > worstDirect.alpha) worstDirect = { alpha: a, bg, x, y };
      const cardBg = [0, 1, 2].map((c) => card.a * card.rgb[c] + (1 - card.a) * bg[c]);
      const ac = neededFor(cardBg);
      if (ac > worstCard.alpha) worstCard = { alpha: ac, bg: cardBg.map(Math.round), x, y };
    }
  }
  return {
    ink: meta.ink,
    ink2: meta.ink2,
    band: { top, bottom },
    worstDirect: { ...worstDirect, bg: `rgb(${worstDirect.bg.join(",")})` },
    worstCard: { ...worstCard, bg: `rgb(${worstCard.bg.join(",")})` },
    directAlphaHistogram: Object.fromEntries(Array.from(directHist.entries()).sort((a, b) => a[0] - b[0])),
  };
}

// Telefon: lekeler durur ama zemin sabittir (fixed), yazı kaydıkça altındaki renk değişir: sayfa ekranın ~%30'u
// adımlarla baştan sona taranır. Masaüstü: lekeler kayar; aynı konum üç ayrı anda (animasyon açık) çekilir.
const CONTRAST_CELLS: Array<[string, Theme]> = [
  ["360", "acik"],
  ["393", "acik"],
  ["412", "acik"],
  ["768", "acik"],
  ["1280", "acik"],
  ["393", "koyu"],
  ["1280", "koyu"],
];

const PAGES: Array<{ name: string; path: string; ready?: string }> = [
  { name: "bugun", path: "/dashboard/today" },
  { name: "plan", path: "/dashboard/plan" },
  { name: "beslenme", path: "/dashboard/nutrition", ready: "#nutrition-title" },
  { name: "ilerleme", path: "/dashboard/progress", ready: 'main[aria-busy="false"]' },
  { name: "ayarlar", path: "/dashboard/settings" },
  { name: "asistan", path: "/dashboard/companion" },
];

/** Gezinme; sayfa kendi adresini yeniden yazıyorsa (Ayarlar ?tab=) oturana kadar bekler, bir kez yeniden dener. */
async function gotoStable(page: Page, path: string) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await page.goto(path, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(1500);
      await page.waitForLoadState("load", { timeout: 15_000 }).catch(() => undefined);
      return;
    } catch (error) {
      if (attempt === 1) throw error;
      await page.waitForTimeout(1500);
    }
  }
}

for (const [key, theme] of CONTRAST_CELLS) {
  test(`kontrast ${key} ${theme}`, async ({ browser }) => {
    test.skip(!want("kontrast"), "KARAR_ONLY");
    test.setTimeout(900_000);
    const desktop = Number(key) >= 1024;
    const { context, page } = await open(browser, key, theme, "kontrast", { history: true });
    const report: Record<string, unknown> = {};
    const notes: string[] = [];
    try {
      for (const target of PAGES) {
        try {
          await gotoStable(page, target.path);
          if (target.ready) await page.locator(target.ready).first().waitFor({ state: "attached", timeout: 30_000 }).catch(() => undefined);
          await settle(page, 1800);
          if (target.name === "plan") {
            await page.getByRole("button", { name: "Hafta", exact: true }).click();
            await clickDay(page, TODAY);
          }
          const vh = await page.evaluate(() => window.innerHeight);
          const max = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
          const step = Math.max(120, Math.round(vh * 0.3));
          const positions: number[] = [];
          for (let y = 0; y < max; y += step) positions.push(y);
          positions.push(Math.max(0, max));
          const scans: unknown[] = [];
          for (const y of desktop ? [0, Math.max(0, max)] : positions) {
            await page.evaluate((top) => window.scrollTo({ top, behavior: "instant" as ScrollBehavior }), y);
            await page.waitForTimeout(450);
            if (desktop) {
              for (const wait of [0, 7000, 7000]) {
                await page.waitForTimeout(wait);
                scans.push({ scrollY: y, ...(await ink2Scan(page, null, "allow")) });
              }
            } else {
              scans.push({ scrollY: y, ...(await ink2Scan(page, null)) });
            }
          }
          report[target.name] = scans;
          if (target.name === "bugun") {
            await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior }));
            await page.waitForTimeout(400);
            await snap(page, `kontrast-bugun__${key}__${theme}`);
            report.aurora = await auroraScan(page);
          }
          if (target.name === "plan") {
            // Cam panel üstünde: görev detayı.
            const row = page.getByRole("button", { name: /Kış lastiklerini.*Ayrıntıları aç/ }).filter({ visible: true }).first();
            await row.scrollIntoViewIfNeeded();
            await row.click();
            await waitSheet(page);
            report.planPanel = [await ink2Scan(page, OPEN_SHEET)];
            await snap(page, `kontrast-panel__${key}__${theme}`);
            await page.keyboard.press("Escape");
            await page.waitForTimeout(700);
          }
        } catch (error) {
          notes.push(`HATA ${target.name}: ${(error as Error).message.split("\n")[0]}`);
        }
      }
    } finally {
      report.notes = notes;
      save(`kontrast__${key}__${theme}`, report);
      await context.close();
    }
  });
}
