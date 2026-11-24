// UI denetiminin kalan küçükleri (3. tur), önce/sonra, 393 ve 1280:
// (1) göreli gün + tarih tek yazımda (Gün Akışı ve Plan; "Yarın · 23 Kasım Pazartesi"),
// (2) "Şimdi" yazımı (Bugün odak kartı ve "Takvimde" hapı, Gün Akışı vurgusu),
// (3) masaüstünde toast sayfa sonundaki son satırı örtmez (telefonda zaten örtmüyor; değişmemeli).
// Yazma yok: görev ve takvim okumaları sentetik (plan/plan-data.ts), saat sabit; tamamlama yazması kalkanda yutulur.
// Görüntüler `.claude/arastirma/ui-denetim/sonra3/<ad>__<genişlik>__<faz>.png`, ölçümler aynı yerde `_olcum/`.
// Koşu (apps/web içinden, yerel sunucu açıkken; faz "once" ya da "sonra"):
//   $env:LIVE_BASE_URL="http://localhost:3001"; $env:KUCUK_FAZ="once"
//   npx playwright test --config tests/live/playwright.config.ts tests/live/audit/kucukler3 --workers 2

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BrowserContext, Page } from "@playwright/test";
import { test } from "../../fixtures.ts";
import { repoRoot } from "../../paths.ts";
import { auditContext, vp } from "../ilerleme-kabuk/helpers.ts";
import { TODAY, installData } from "../plan/plan-data.ts";

test.describe.configure({ mode: "parallel", timeout: 300_000 });

const PHASE = process.env.KUCUK_FAZ === "sonra" ? "sonra" : "once";
const OUT = join(repoRoot(), ".claude", "arastirma", "ui-denetim", "sonra3");
const MEASURE = join(OUT, "_olcum");
const WIDTHS = ["393", "1280"] as const;
const TOMORROW = "2026-11-23";

const at = (time: string) => new Date(`${TODAY}T${time}:00+03:00`);

function save(name: string, data: unknown) {
  mkdirSync(MEASURE, { recursive: true });
  writeFileSync(join(MEASURE, `${name}__${PHASE}.json`), JSON.stringify(data, null, 2));
}

async function snap(page: Page, name: string) {
  mkdirSync(OUT, { recursive: true });
  // Next geliştirme rozeti (sol alt) görüntüye girmesin.
  await page
    .evaluate(() => document.querySelectorAll("nextjs-portal").forEach((el) => ((el as HTMLElement).style.display = "none")))
    .catch(() => undefined);
  await page.screenshot({ path: join(OUT, `${name}__${PHASE}.png`), scale: "css", animations: "disabled", caret: "hide" });
}

/** /api/ai ve /api/nutrition hiç gerçek uca gitmez (model çağrısı yok): okuma uçlarına boş cevap, kalanı 503. */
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

async function open(browser: Parameters<typeof auditContext>[0], key: string, label: string, clock: Date) {
  const { context, page } = await auditContext(browser, vp(key), { theme: "acik", label: `kucukler3 ${label} ${key}` });
  await guardModelRoutes(context);
  await installData(context, { tasks: "synthetic", calendar: "synthetic" });
  await page.clock.setFixedTime(clock);
  page.setDefaultTimeout(20_000);
  // Geliştirme sunucusu rotayı ilk açılışta derler: gezinmeye daha uzun süre.
  page.setDefaultNavigationTimeout(90_000);
  return { context, page };
}

/** Sayfa oturması: networkidle bu hedefte hiç oluşmaz; yükleme, yazı tipi ve yükleme iskeletleri. */
async function settle(page: Page, ms = 1500) {
  await page.waitForLoadState("load", { timeout: 15_000 }).catch(() => undefined);
  await page.evaluate(() => document.fonts?.ready).catch(() => undefined);
  await page
    .waitForFunction(() => !document.querySelector('main[aria-busy="true"]'), undefined, { timeout: 20_000 })
    .catch(() => undefined);
  await page.waitForTimeout(ms);
}

/** Tanıtım katmanı (görülmemişse) kapatılır; veri yazmaz (yalnız localStorage). */
async function dismissIntro(page: Page) {
  const intro = page.locator('[role="dialog"][aria-modal="true"]').filter({ hasNot: page.locator(".lm-sheet-handle") });
  if (!(await intro.first().isVisible().catch(() => false))) return;
  const skip = intro.getByRole("button", { name: /Şimdilik geç|Kapat|Sonra/i }).first();
  if (await skip.isVisible().catch(() => false)) await skip.click();
  else await page.keyboard.press("Escape");
  await page.waitForTimeout(600);
}

async function clickDay(page: Page, dateKey: string) {
  const day = page.locator(`[role="radio"][data-day="${dateKey}"]`).filter({ visible: true }).first();
  const box = await day.boundingBox();
  await day.click(box ? { position: { x: box.width / 2, y: Math.min(14, box.height / 2) } } : undefined);
  await page.waitForTimeout(800);
}

/** Görünür metni "şimdi" / "şu an" olan (çocuksuz) öğeler: yazım ve yeri. */
async function nowLabels(page: Page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>("main *"))
      .filter((el) => el.children.length === 0 && /^(şimdi|şu an)$/i.test((el.textContent || "").trim()))
      .filter((el) => el.getBoundingClientRect().width > 0 && !el.closest(".sr-only"))
      .map((el) => ({ text: (el.textContent || "").trim(), where: (el.closest("section, article, li")?.textContent || "").trim().slice(0, 60) })),
  );
}

// --- 1. Tarih yazımı -----------------------------------------------------------------------------------------------

for (const key of WIDTHS) {
  test(`tarih ${key}`, async ({ browser }) => {
    const { context, page } = await open(browser, key, "tarih", at("19:30"));
    const log: Record<string, unknown> = {};
    try {
      await page.goto("/dashboard/day-flow", { waitUntil: "domcontentloaded" });
      const flowDate = page.locator('main p.lm-sub[aria-live="polite"]').first();
      await flowDate.waitFor({ timeout: 60_000 });
      await dismissIntro(page);
      await settle(page);
      log.dayFlowToday = (await flowDate.textContent())?.trim();
      await page.getByRole("button", { name: "Sonraki gün" }).filter({ visible: true }).first().click();
      await page.waitForTimeout(1200);
      log.dayFlowTomorrow = (await flowDate.textContent())?.trim();
      await snap(page, `tarih-gun-akisi-yarin__${key}`);

      await page.goto("/dashboard/plan", { waitUntil: "domcontentloaded" });
      const agendaTitle = page.locator("#plan-agenda-title");
      await agendaTitle.waitFor({ timeout: 60_000 });
      await dismissIntro(page);
      await settle(page);
      await page.getByRole("button", { name: "Hafta", exact: true }).click().catch(() => undefined);
      await clickDay(page, TODAY);
      log.planToday = (await agendaTitle.textContent())?.trim();
      await agendaTitle.scrollIntoViewIfNeeded();
      await page.waitForTimeout(500);
      await snap(page, `tarih-plan-bugun__${key}`);
      // Yarın (Pazartesi) sonraki haftada: Plan o günle açılır.
      await page.goto(`/dashboard/plan?date=${TOMORROW}`, { waitUntil: "domcontentloaded" });
      await agendaTitle.waitFor({ timeout: 60_000 });
      await settle(page);
      log.planTomorrow = (await agendaTitle.textContent())?.trim();
      log.planTomorrowLines = await agendaTitle.evaluate((el) => {
        const lineHeight = parseFloat(getComputedStyle(el).lineHeight);
        return lineHeight ? Math.round(el.getBoundingClientRect().height / lineHeight) : null;
      });
      await agendaTitle.scrollIntoViewIfNeeded();
      await page.waitForTimeout(500);
      await snap(page, `tarih-plan-yarin__${key}`);
    } finally {
      save(`tarih__${key}`, log);
      await context.close();
    }
  });
}

// --- 2. "Şimdi" -----------------------------------------------------------------------------------------------------

for (const key of WIDTHS) {
  test(`simdi ${key}`, async ({ browser }) => {
    const log: Record<string, unknown> = {};
    try {
      // 18:10: "Çamaşırları katla" (18:00–18:30) sürüyor → Bugün odak kartında süre "Şimdi", Gün Akışı'nda "Şu an".
      {
        const { context, page } = await open(browser, key, "simdi-gorev", at("18:10"));
        try {
          await page.goto("/dashboard/today", { waitUntil: "domcontentloaded" });
          await page.locator("main header").first().waitFor({ timeout: 60_000 });
          await dismissIntro(page);
          await settle(page, 2000);
          log.todayTask = await nowLabels(page);
          await snap(page, `simdi-bugun-gorev__${key}`);

          await page.goto("/dashboard/day-flow", { waitUntil: "domcontentloaded" });
          await page.locator('main p.lm-sub[aria-live="polite"]').first().waitFor({ timeout: 60_000 });
          await settle(page, 2000);
          log.dayFlow = await nowLabels(page);
          await snap(page, `simdi-gun-akisi__${key}`);
        } finally {
          await context.close();
        }
      }
      // 14:45: takvim etkinliği (14:30–15:30) sürüyor → "Takvimde" satırında "Şimdi" hapı.
      {
        const { context, page } = await open(browser, key, "simdi-takvim", at("14:45"));
        try {
          await page.goto("/dashboard/today", { waitUntil: "domcontentloaded" });
          await page.locator("main header").first().waitFor({ timeout: 60_000 });
          await dismissIntro(page);
          await settle(page, 2000);
          log.todayCalendar = await nowLabels(page);
          const pill = page.locator("main").getByText("Şimdi", { exact: true }).filter({ visible: true }).last();
          if (await pill.count()) await pill.scrollIntoViewIfNeeded().catch(() => undefined);
          await page.waitForTimeout(500);
          await snap(page, `simdi-bugun-takvim__${key}`);
        } finally {
          await context.close();
        }
      }
    } finally {
      save(`simdi__${key}`, log);
    }
  });
}

// --- 3. Toast ve sayfa sonu -----------------------------------------------------------------------------------------

/** Toast, son ajanda satırı ("Yarının çantasını hazırla") ve sayfa sonu payları. */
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
    const main = document.querySelector("main");
    const pageEl = main?.parentElement ?? null;
    const de = document.documentElement;
    return {
      vw: window.innerWidth,
      vh: window.innerHeight,
      scrollY: round(window.scrollY),
      maxScroll: round(de.scrollHeight - window.innerHeight),
      toast: tr ? { top: round(tr.top), bottom: round(tr.bottom), left: round(tr.left), right: round(tr.right), h: round(tr.height) } : null,
      toastText: toast?.innerText.replace(/\s+/g, " ").trim() ?? null,
      lastRow: rr ? { top: round(rr.top), bottom: round(rr.bottom), left: round(rr.left), right: round(rr.right) } : null,
      lastRowCoveredPx: rr && tr && tr.left < rr.right && tr.right > rr.left ? round(Math.max(0, rr.bottom - tr.top)) : 0,
      lastRowToViewportBottom: rr ? round(window.innerHeight - rr.bottom) : null,
      pagePaddingBottom: pageEl ? getComputedStyle(pageEl).paddingBottom : null,
      htmlToastOpen: de.dataset.toastOpen ?? null,
    };
  });
}

// Asistan (≥1024 pencereye sığar, toast payı almaz): alt dolgu ve yazma alanının masaüstü toast alanıyla kesişimi
// (toast sağ altta: alttan 24 px, 58 px yüksek, en çok ~400 px geniş). Görüntü yalnız sayfanın oturduğunu gösterir.
test("asistan 1280", async ({ browser }) => {
  const { context, page } = await open(browser, "1280", "asistan", at("19:30"));
  try {
    await page.goto("/dashboard/companion", { waitUntil: "domcontentloaded" });
    await page.locator("main textarea").first().waitFor({ timeout: 60_000 });
    await dismissIntro(page);
    await settle(page);
    const geometry = await page.evaluate(() => {
      const main = document.querySelector("main");
      const pageEl = main?.parentElement ?? null;
      const composer = document.querySelector("main textarea")?.closest("form") ?? document.querySelector("main textarea");
      const r = composer?.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const toastArea = { left: vw - 24 - 400, right: vw - 24, top: vh - 24 - 58, bottom: vh - 24 };
      return {
        vw,
        vh,
        docScrolls: document.documentElement.scrollHeight > vh,
        pagePaddingBottom: pageEl ? getComputedStyle(pageEl).paddingBottom : null,
        fitWindow: main?.hasAttribute("data-fit-window") ?? null,
        composer: r ? { top: r.top, bottom: r.bottom, left: r.left, right: r.right } : null,
        toastArea,
        composerUnderToastArea: r ? r.right > toastArea.left && r.bottom > toastArea.top && r.top < toastArea.bottom : null,
      };
    });
    save("asistan__1280", geometry);
    await snap(page, "asistan__1280");
  } finally {
    await context.close();
  }
});

for (const key of WIDTHS) {
  test(`toast ${key}`, async ({ browser }) => {
    const { context, page } = await open(browser, key, "toast", at("19:30"));
    const report: Record<string, unknown> = {};
    try {
      await page.goto("/dashboard/plan", { waitUntil: "domcontentloaded" });
      await page.locator("#plan-agenda-title").waitFor({ timeout: 60_000 });
      await dismissIntro(page);
      await settle(page);
      await page.getByRole("button", { name: "Hafta", exact: true }).click().catch(() => undefined);
      await clickDay(page, TODAY);
      await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" as ScrollBehavior }));
      await page.waitForTimeout(600);
      report.before = await toastGeometry(page);
      await snap(page, `toast-plan-once-tikla__${key}`);
      await page.getByRole("button", { name: "Çamaşırları katla: tamamla" }).filter({ visible: true }).first().click();
      // Toast yayı (620 ms) ve varsa yumuşak kaydırma bitsin.
      await page.waitForTimeout(1400);
      report.open = await toastGeometry(page);
      await snap(page, `toast-plan-son__${key}`);
      // Toast kapanınca (düğmeli 10 sn) sayfa nereye oturuyor.
      await page.waitForFunction(() => !document.querySelector('.lm-toast[data-state="open"]'), undefined, { timeout: 15_000 }).catch(() => undefined);
      await page.waitForTimeout(900);
      report.closed = await toastGeometry(page);
      await snap(page, `toast-plan-kapandi__${key}`);
    } finally {
      save(`toast__${key}`, report);
      await context.close();
    }
  });
}
