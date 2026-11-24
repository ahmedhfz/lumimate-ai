// UI denetiminin kalan küçükleri (4. tur), önce/sonra, 393 ve 1280:
// (1) Asistan'da masaüstü toast'ı yazma alanını (gönder düğmesi) örtmez; telefonda zaten örtmüyor, değişmemeli. Gerçek
//     toast: sahte eylem kartında "Geri al"a basılır, istek kalkanda 503 alır ve "Tekrar dene"li hata toast'ı çıkar.
//     1280'de ayrıca 720 / 840 / 860 / 900 / 1000 px pencere yüksekliği ve çok satırlı yazma alanı (800, 900) ölçülür.
// (2) Başka sayfada (Plan) toast'ın yeri değişmez.
// (3) Süren görev Bugün'de ve Gün Akışı'nda aynı kelimeyle ("Şimdi") anılır.
// Yazma yok: görev ve takvim okumaları sentetik (plan/plan-data.ts), sohbet sahte (asistan/fake-data.ts), saat sabit;
// /api/ai ve /api/nutrition hiçbir gerçek uca gitmez, tamamlama yazması kalkanda yutulur.
// Görüntüler `.claude/arastirma/ui-denetim/sonra4/<ad>__<faz>.png`, ölçümler aynı yerde `_olcum/`.
// Koşu (apps/web içinden, yerel sunucu açıkken; faz "once" ya da "sonra"):
//   $env:LIVE_BASE_URL="http://localhost:3001"; $env:KUCUK_FAZ="once"
//   npx playwright test --config tests/live/playwright.config.ts tests/live/audit/kucukler4 --workers 2

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BrowserContext, Page } from "@playwright/test";
import { test } from "../../fixtures.ts";
import { repoRoot } from "../../paths.ts";
import { FAKE_THREAD_ID, fakeHistory } from "../asistan/fake-data.ts";
import { gotoAssistant, openAssistant, type Viewport } from "../asistan/helpers.ts";
import { auditContext, vp } from "../ilerleme-kabuk/helpers.ts";
import { TODAY, installData } from "../plan/plan-data.ts";

test.describe.configure({ mode: "parallel", timeout: 300_000 });

const PHASE = process.env.KUCUK_FAZ === "sonra" ? "sonra" : "once";
const OUT = join(repoRoot(), ".claude", "arastirma", "ui-denetim", "sonra4");
const MEASURE = join(OUT, "_olcum");
const WIDTHS = ["393", "1280"] as const;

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
  const { context, page } = await auditContext(browser, vp(key), { theme: "acik", label: `kucukler4 ${label} ${key}` });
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

// --- 1. Asistan: toast ve yazma alanı -------------------------------------------------------------------------------

/** Açık toast, görünür yazma alanı ve gönder düğmesi; kesişimler (px). */
async function assistantGeometry(page: Page) {
  return page.evaluate(() => {
    const round = (n: number) => Math.round(n * 10) / 10;
    const box = (el: Element | null | undefined) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { top: round(r.top), bottom: round(r.bottom), left: round(r.left), right: round(r.right), h: round(r.height) };
    };
    const visible = (el: Element) => el.getBoundingClientRect().width > 0;
    const toast = document.querySelector<HTMLElement>('.lm-toast[data-state="open"]');
    const form = Array.from(document.querySelectorAll<HTMLFormElement>('form[aria-label="Lumi\'ye mesaj"]')).find(visible) ?? null;
    const buttons = form ? Array.from(form.querySelectorAll<HTMLButtonElement>("button")).filter(visible) : [];
    const send = buttons.at(-1) ?? null;
    const t = box(toast);
    const c = box(form);
    const s = box(send);
    const overlap = (a: typeof t, b: typeof t) =>
      a && b ? round(Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)) * (a.left < b.right && a.right > b.left ? 1 : 0)) : null;
    return {
      vw: window.innerWidth,
      vh: window.innerHeight,
      toast: t,
      toastText: toast?.innerText.replace(/\s+/g, " ").trim() ?? null,
      toastWrapBottom: toast?.parentElement ? getComputedStyle(toast.parentElement).bottom : null,
      composer: c,
      send: s,
      sendLabel: send?.getAttribute("aria-label") ?? null,
      toastOverComposerPx: overlap(t, c),
      toastOverSendPx: overlap(t, s),
      gapToastToComposer: t && c ? round(c.top - t.bottom) : null,
    };
  });
}

const ASSISTANT_CASES: { name: string; vp: Viewport; lines?: number }[] = [
  { name: "393", vp: { name: "393", width: 393, height: 873, mobile: true } },
  { name: "1280", vp: { name: "1280", width: 1280, height: 800, mobile: false } },
  { name: "1280x720", vp: { name: "1280x720", width: 1280, height: 720, mobile: false } },
  { name: "1280x800-cok-satir", vp: { name: "1280", width: 1280, height: 800, mobile: false }, lines: 4 },
  { name: "1280x840", vp: { name: "1280x840", width: 1280, height: 840, mobile: false } },
  { name: "1280x860", vp: { name: "1280x860", width: 1280, height: 860, mobile: false } },
  { name: "1280x900", vp: { name: "1280x900", width: 1280, height: 900, mobile: false } },
  { name: "1280x1000", vp: { name: "1280x1000", width: 1280, height: 1000, mobile: false } },
  { name: "1280x900-cok-satir", vp: { name: "1280x900", width: 1280, height: 900, mobile: false }, lines: 4 },
];

for (const item of ASSISTANT_CASES) {
  test(`asistan toast ${item.name}`, async ({ browser }) => {
    const { context, page } = await openAssistant(
      browser,
      item.vp,
      "light",
      { aiGuard: true, history: fakeHistory(FAKE_THREAD_ID) },
      `kucukler4 asistan ${item.name}`,
    );
    const log: Record<string, unknown> = {};
    try {
      page.setDefaultNavigationTimeout(90_000);
      await gotoAssistant(page);
      await dismissIntro(page);
      if (item.lines) {
        const field = page.locator('form[aria-label="Lumi\'ye mesaj"] textarea').filter({ visible: true }).first();
        await field.fill(Array.from({ length: item.lines }, (_, i) => `Satır ${i + 1}`).join("\n"));
        await page.waitForTimeout(400);
      }
      log.before = await assistantGeometry(page);
      const undo = page.getByRole("button", { name: /^Geri al: Görev eklendi: Diş/ }).filter({ visible: true }).first();
      await undo.evaluate((el) => el.scrollIntoView({ block: "center" }));
      await page.waitForTimeout(300);
      await undo.click();
      await page.locator('.lm-toast[data-state="open"]').waitFor({ timeout: 15_000 });
      await page.waitForTimeout(1200);
      log.open = await assistantGeometry(page);
      await snap(page, `asistan-toast__${item.name}`);
    } finally {
      save(`asistan-toast__${item.name}`, log);
      await context.close();
    }
  });
}

// --- 2. Başka sayfada toast (Plan) ----------------------------------------------------------------------------------

for (const key of WIDTHS) {
  test(`plan toast ${key}`, async ({ browser }) => {
    const { context, page } = await open(browser, key, "plan-toast", at("19:30"));
    const log: Record<string, unknown> = {};
    try {
      await page.goto("/dashboard/plan", { waitUntil: "domcontentloaded" });
      await page.locator("#plan-agenda-title").waitFor({ timeout: 60_000 });
      await dismissIntro(page);
      await settle(page);
      await page.getByRole("button", { name: "Hafta", exact: true }).click().catch(() => undefined);
      await clickDay(page, TODAY);
      await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" as ScrollBehavior }));
      await page.waitForTimeout(600);
      await page.getByRole("button", { name: "Çamaşırları katla: tamamla" }).filter({ visible: true }).first().click();
      await page.locator('.lm-toast[data-state="open"]').waitFor({ timeout: 15_000 });
      await page.waitForTimeout(1400);
      log.open = await page.evaluate(() => {
        const toast = document.querySelector<HTMLElement>('.lm-toast[data-state="open"]');
        const r = toast?.getBoundingClientRect();
        return {
          vw: window.innerWidth,
          vh: window.innerHeight,
          toast: r ? { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right) } : null,
          toastWrapBottom: toast?.parentElement ? getComputedStyle(toast.parentElement).bottom : null,
          liftVar: toast?.parentElement?.style.getPropertyValue("--lm-toast-lift") || null,
        };
      });
      await snap(page, `toast-plan__${key}`);
    } finally {
      save(`toast-plan__${key}`, log);
      await context.close();
    }
  });
}

// --- 3. "Şimdi" -----------------------------------------------------------------------------------------------------

/** Görünür metni "şimdi" / "şu an" olan (çocuksuz) öğeler ve Gün Akışı etiket düğmelerinin erişilebilir adları. */
async function nowLabels(page: Page) {
  return page.evaluate(() => ({
    visible: Array.from(document.querySelectorAll<HTMLElement>("main *"))
      .filter((el) => el.children.length === 0 && /^(şimdi|şu an)( · .*)?$/i.test((el.textContent || "").trim()))
      .filter((el) => el.getBoundingClientRect().width > 0 && !el.closest(".sr-only"))
      .map((el) => (el.textContent || "").trim()),
    ariaLabels: Array.from(document.querySelectorAll<HTMLElement>("main [aria-label]"))
      .map((el) => el.getAttribute("aria-label") || "")
      .filter((label) => /şimdi|şu an/i.test(label)),
  }));
}

for (const key of WIDTHS) {
  test(`simdi ${key}`, async ({ browser }) => {
    // 18:10: "Çamaşırları katla" (18:00–18:30) sürüyor → Bugün'de süre "Şimdi", Gün Akışı'nda vurgulu görevin etiketi.
    const { context, page } = await open(browser, key, "simdi", at("18:10"));
    const log: Record<string, unknown> = {};
    try {
      await page.goto("/dashboard/today", { waitUntil: "domcontentloaded" });
      await page.locator("main header").first().waitFor({ timeout: 60_000 });
      await dismissIntro(page);
      await settle(page, 2000);
      log.today = await nowLabels(page);
      await snap(page, `simdi-bugun__${key}`);

      await page.goto("/dashboard/day-flow", { waitUntil: "domcontentloaded" });
      await page.locator('main p.lm-sub[aria-live="polite"]').first().waitFor({ timeout: 60_000 });
      await settle(page, 2000);
      log.dayFlow = await nowLabels(page);
      log.legend = await page.evaluate(() =>
        Array.from(document.querySelectorAll('ul[aria-label="Renkler"]'))
          .filter((el) => el.getBoundingClientRect().width > 0)
          .map((el) => (el as HTMLElement).innerText.replace(/\s+/g, " ").trim()),
      );
      await snap(page, `simdi-gun-akisi__${key}`);
    } finally {
      save(`simdi__${key}`, log);
      await context.close();
    }
  });
}
