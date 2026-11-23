// UI denetiminde ürün kararı bekleyen üç bulgunun önce/sonra doğrulaması (yerel sunucu, canlı oturum, yazma kalkanı açık):
// - N-12 Beslenme: öğün satırları sabit tür sırasıyla (kahvaltı, öğle, akşam, ara öğün), aynı öğünün kalemleri saat sırasıyla.
// - S-4 Ayarlar: hava durumu şehrini "Kaldır" önce onay sorar; "Vazgeç" istek atmaz, onay isteği kalkana takılır.
// - B-12 Bugün / Gün Akışı / Plan: tarih tek biçimde ("23 Kasım Pazartesi").
// Hesap boş: dolu durumlar okuma cevapları değiştirilerek (route.fulfill) üretilir; veri yazan istek kalkanda yutulur.
// Görüntüler: .claude/arastirma/ui-denetim/sonra2/kararlar/<yüzey>__393__<tema>__<faz>.png, ölçümler _olcum/ altında.
// Çalıştırma (apps/web içinden, yerel sunucu açıkken; faz "once" ya da "sonra"):
//   $env:LIVE_BASE_URL="http://localhost:3001"; $env:KARAR_FAZ="sonra"
//   npx playwright test --config tests/live/playwright.config.ts tests/live/audit/kararlar --workers 3

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page, Route } from "@playwright/test";
import { expect, test } from "../../fixtures.ts";
import { repoRoot } from "../../paths.ts";
import { fakeCalendarConnection, fakeWeatherLocation } from "../ayarlar/fakes.ts";
import { VIEWPORTS as SETTINGS_VIEWPORTS, fakeRead, openAudit, waitAiReady, type Theme } from "../ayarlar/kit.ts";
import { buildDay, installFakeReads, istanbulToday } from "../beslenme/fake-data.ts";
import { gotoNutrition, openPage as openNutritionPage, VIEWPORTS as NUTRITION_VIEWPORTS } from "../beslenme/helpers.ts";
import { openContext as openPlanContext, VIEWPORTS as PLAN_VIEWPORTS } from "../plan/audit-kit.ts";
import { installData } from "../plan/plan-data.ts";

const PHASE = process.env.KARAR_FAZ === "once" ? "once" : "sonra";
const OUT = join(repoRoot(), ".claude", "arastirma", "ui-denetim", "sonra2", "kararlar");
const OUT_DATA = join(OUT, "_olcum");
mkdirSync(OUT_DATA, { recursive: true });

// Next geliştirme rozeti ("N Issues") düzenin üstüne biner: görüntüde gizlenir.
const HIDE_DEV = "nextjs-portal{display:none !important}";
const OPEN_DIALOG = 'section[role="dialog"][data-state="open"]';

test.describe.configure({ mode: "parallel" });
test.use({ actionTimeout: 15_000, navigationTimeout: 60_000 });

function shotPath(surface: string, theme: Theme = "acik") {
  return join(OUT, `${surface}__393__${theme}__${PHASE}.png`);
}

async function snap(page: Page, surface: string, opts: { theme?: Theme; locator?: Locator } = {}) {
  const options = { path: shotPath(surface, opts.theme), animations: "disabled" as const, caret: "hide" as const, scale: "css" as const, style: HIDE_DEV };
  if (opts.locator) await opts.locator.screenshot(options);
  else await page.screenshot(options);
}

function saveData(name: string, data: unknown) {
  writeFileSync(join(OUT_DATA, `${name}__${PHASE}.json`), JSON.stringify(data, null, 2));
}

/**
 * Next geliştirme rozeti tıklamaları da örtüyor (ör. "1 Insight" panelin "Vazgeç"inin üstünde): her belgede gizlenir.
 * Konsol hata/uyarıları ayrıca toplanır (rozetin ne dediği ölçüme yazılır).
 */
async function watchPage(page: Page) {
  const messages: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") messages.push(`${message.type()}: ${message.text().slice(0, 240)}`);
  });
  await page.addInitScript((css) => {
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = css;
      document.head.appendChild(style);
    });
  }, HIDE_DEV);
  return messages;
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

// --- N-12: öğün sırası ---------------------------------------------------------------------------------------------

// Kahvaltı kalemleri sunucunun döndüğü sıranın TERSİ ile gelir (saatleri farklı): istemci saat sırasına koymalı.
const BREAKFAST_TIMES: Record<string, string> = {
  "Haşlanmış yumurta": "05:12",
  "Tam buğday ekmeği": "05:14",
  "Beyaz peynir (tam yağlı)": "05:31",
  "Siyah zeytin": "05:33",
  "Domates ve salatalık": "05:58",
};

async function installShuffledDay(page: Page, dayKey: string) {
  await installFakeReads(page, { fillWeek: true });
  // Sonra kurulan route önce çalışır: gün cevabı burada kurulur (gerçek cevap route.fetch ile okunur, salt okuma).
  await page.route("**/rest/v1/rpc/get_nutrition_day", async (route: Route) => {
    const day = JSON.parse(route.request().postData() || "{}").p_day as string;
    const response = await route.fetch();
    const body = await response.json();
    if (day !== dayKey) return route.fulfill({ response, json: body });
    const filled = buildDay(body, dayKey, "dolu") as { entries: Array<{ meal: string; name: string; created_at: string }> };
    const breakfast = filled.entries
      .filter((entry) => entry.meal === "breakfast")
      .map((entry) => ({ ...entry, created_at: `${dayKey}T${BREAKFAST_TIMES[entry.name] ?? "05:12"}:00.000+00:00` }))
      .reverse();
    const rest = filled.entries.filter((entry) => entry.meal !== "breakfast");
    return route.fulfill({ response, json: { ...filled, entries: [...breakfast, ...rest] } });
  });
}

test("N-12 Beslenme öğün sırası 393", async ({ browser }) => {
  test.setTimeout(240_000);
  const { context, page } = await openNutritionPage(browser, NUTRITION_VIEWPORTS.m393, "acik", `kararlar-n12-${PHASE}`);
  const today = istanbulToday();
  const consoleMessages = await watchPage(page);
  await installShuffledDay(page, today);
  await gotoNutrition(page);
  await dismissIntro(page);

  const meals = page.locator('section[aria-label="Öğünler"]');
  await meals.scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
  const rows = await meals.locator("li > button").evaluateAll((buttons) =>
    buttons.map((button) => (button.getAttribute("aria-label") ?? "").split(". ")[0]),
  );
  await snap(page, "beslenme-ogunler");
  await snap(page, "beslenme-ogunler-kart", { locator: meals });

  // Kahvaltı detayı: kalemlerin sırası (sunucu cevabı ters sırada).
  await meals.locator('li > button[aria-label^="Kahvaltı"]').click();
  const detail = page.locator(OPEN_DIALOG).last();
  await detail.waitFor({ state: "visible" });
  await page.waitForTimeout(900);
  const breakfastItems = await detail.locator('ul[aria-label="Kahvaltı kalemleri"] > li button[aria-expanded]').evaluateAll((buttons) =>
    buttons.map((button) => (button.querySelector("span")?.textContent ?? "").trim()),
  );
  await snap(page, "beslenme-kahvalti-detay");

  // Kalem düzenleyicisindeki öğün seçimi (aynı sabit sıra). Kaydetmeden kapatılır.
  await detail.locator('ul[aria-label="Kahvaltı kalemleri"] > li button[aria-expanded]').first().click();
  await page.waitForTimeout(700);
  const picker = await detail.locator('[role="group"][aria-label="Öğün"] button').evaluateAll((buttons) =>
    buttons.map((button) => (button.textContent ?? "").trim()),
  );
  await snap(page, "beslenme-ogun-secimi", { locator: detail.locator('[role="group"][aria-label="Öğün"]') });

  saveData("beslenme", { today, rows, breakfastItems, picker, expectedBreakfast: Object.keys(BREAKFAST_TIMES), consoleMessages });
  await context.close();
});

// --- S-4: Kaldır onayı ---------------------------------------------------------------------------------------------

for (const theme of ["acik", "koyu"] as Theme[]) {
  test(`S-4 Ayarlar Kaldır onayı 393 ${theme}`, async ({ browser }) => {
    test.skip(PHASE === "once" && theme === "koyu", "önce fazında yalnız açık tema");
    test.setTimeout(240_000);
    const { context, page, shield } = await openAudit(browser, SETTINGS_VIEWPORTS["393"], theme, `kararlar-s4-${PHASE}-${theme}`);
    await fakeRead(context, "**/api/weather/location", fakeWeatherLocation());
    await fakeRead(context, "**/api/integrations/google-calendar", fakeCalendarConnection("needs_reauth"));
    const weatherWrites = () =>
      shield.blocked.filter((entry) => new URL(entry.url).pathname === "/api/weather/location").map((entry) => `${entry.method} ${entry.fakeStatus}`);
    const log: Record<string, unknown> = {};
    log.consoleMessages = await watchPage(page);

    await page.goto("/dashboard/settings?tab=ai-memory", { waitUntil: "domcontentloaded" });
    await waitAiReady(page);
    const remove = page.getByRole("button", { name: "Hava durumu şehrini kaldır" });
    await remove.waitFor({ timeout: 60_000 });
    const section = page.locator('section[aria-labelledby="settings-ai-connections"]');
    await section.scrollIntoViewIfNeeded();
    await page.waitForTimeout(600);
    await snap(page, "ayarlar-baglantilar", { theme, locator: section });

    await remove.click();
    await page.waitForTimeout(1500);
    const dialog = page.locator(OPEN_DIALOG).last();
    log.afterFirstTap = { dialogOpen: await dialog.isVisible().catch(() => false), weatherWrites: weatherWrites() };
    await snap(page, "ayarlar-kaldir-dokunus", { theme });

    if (PHASE === "sonra") {
      expect(await dialog.isVisible()).toBe(true);
      log.dialog = {
        title: (await dialog.locator("h2").first().textContent())?.trim(),
        description: (await dialog.locator("p").first().textContent())?.trim(),
        buttons: await dialog.locator("button").evaluateAll((buttons) => buttons.map((button) => button.textContent?.trim()).filter(Boolean)),
      };
      expect(weatherWrites()).toEqual([]);

      // Vazgeç: panel kapanır, istek yok, şehir yerinde.
      await dialog.getByRole("button", { name: "Vazgeç", exact: true }).click();
      await page.waitForTimeout(1200);
      log.afterCancel = {
        dialogOpen: await page.locator(OPEN_DIALOG).count(),
        weatherWrites: weatherWrites(),
        cityShown: await section.getByText("Mustafakemalpaşa").first().isVisible(),
        focused: await page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent ?? null),
      };
      expect(weatherWrites()).toEqual([]);
      await snap(page, "ayarlar-vazgec-sonrasi", { theme, locator: section });

      // Onay: DELETE kalkana takılır (gerçek kaldırma yok), toast "Geri al"lı.
      await remove.click();
      await dialog.waitFor({ state: "visible" });
      await page.waitForTimeout(700);
      await dialog.getByRole("button", { name: "Kaldır", exact: true }).click();
      await page.waitForTimeout(1500);
      log.afterConfirm = {
        dialogOpen: await page.locator(OPEN_DIALOG).count(),
        weatherWrites: weatherWrites(),
        toast: (await page.locator('[role="status"]').allTextContents()).map((text) => text.trim()).filter(Boolean),
        focused: await page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent ?? null),
      };
      expect(weatherWrites()).toEqual(["DELETE 200"]);
      await snap(page, "ayarlar-onay-sonrasi", { theme });

      // Takvim "Bağlantıyı kaldır" zaten onay panelini açıyor (değişmedi): yalnız açılıp kapatılır.
      await page.getByRole("button", { name: /Bağlantıyı kaldır|Google Takvim bağlantısını kaldır/ }).first().click();
      await page.locator(OPEN_DIALOG).last().waitFor({ state: "visible" });
      await page.waitForTimeout(700);
      log.calendarConfirm = (await page.locator(OPEN_DIALOG).last().locator("h2").first().textContent())?.trim();
      await snap(page, "ayarlar-takvim-kaldir-onayi", { theme });
      await page.locator(OPEN_DIALOG).last().getByRole("button", { name: "Vazgeç", exact: true }).click();
      await page.waitForTimeout(800);
    }

    log.allBlocked = shield.blocked.map((entry) => `${entry.method} ${new URL(entry.url).pathname} ${entry.fakeStatus}`);
    saveData(`ayarlar-${theme}`, log);
    await context.close();
  });
}

// --- B-12: tarih biçimi --------------------------------------------------------------------------------------------

test("B-12 Bugün, Gün Akışı ve Plan tarih biçimi 393", async ({ browser }) => {
  test.setTimeout(300_000);
  const { context, page } = await openPlanContext(browser, PLAN_VIEWPORTS["393"], "acik", `kararlar-b12-${PHASE}`);
  // Görevler gerçek (hesap boş); takvim etkinlikleri sentetik (25 Kasım "Konser" ve çok günlü "Antalya tatili").
  await installData(context, { tasks: "real", calendar: "synthetic" });
  const log: Record<string, unknown> = {};
  log.consoleMessages = await watchPage(page);

  await page.goto("/dashboard/today", { waitUntil: "domcontentloaded" });
  const todayDate = page.locator("main header p.lm-cap > span").first();
  await todayDate.waitFor({ timeout: 60_000 });
  await dismissIntro(page);
  await page.waitForTimeout(1500);
  log.today = (await todayDate.textContent())?.trim();
  await snap(page, "bugun-ust");

  await page.goto("/dashboard/day-flow", { waitUntil: "domcontentloaded" });
  const flowDate = page.locator('main p.lm-sub[aria-live="polite"]').first();
  await flowDate.waitFor({ timeout: 60_000 });
  await dismissIntro(page);
  await page.waitForTimeout(1200);
  log.dayFlow = (await flowDate.textContent())?.trim();
  await snap(page, "gun-akisi-ust");
  // Bir gün ileri: "Yarın · …"
  await page.getByRole("button", { name: /Sonraki gün/ }).first().click();
  await page.waitForTimeout(900);
  log.dayFlowNext = (await flowDate.textContent())?.trim();

  await page.goto("/dashboard/plan", { waitUntil: "domcontentloaded" });
  const agendaTitle = page.locator("#plan-agenda-title");
  await agendaTitle.waitFor({ timeout: 60_000 });
  await dismissIntro(page);
  await page.waitForTimeout(1500);
  log.planToday = (await agendaTitle.textContent())?.trim();
  await snap(page, "plan-bugun");

  const target = "2026-11-25";
  const day = page.locator(`[role="radio"][data-day="${target}"]`).filter({ visible: true }).first();
  if (await day.count()) {
    const box = await day.boundingBox();
    await day.click(box ? { position: { x: box.width / 2, y: Math.min(14, box.height / 2) } } : undefined);
    await page.waitForTimeout(900);
    log.planOtherDay = (await agendaTitle.textContent())?.trim();
    await snap(page, "plan-baska-gun");
    const event = page.getByRole("button", { name: /Konser/ }).first();
    if (await event.isVisible().catch(() => false)) {
      await event.click();
      const sheet = page.locator(OPEN_DIALOG).last();
      await sheet.waitFor({ state: "visible" });
      await page.waitForTimeout(900);
      log.eventSheet = (await sheet.locator("p").first().textContent())?.trim();
      await snap(page, "plan-etkinlik-paneli");
      await page.keyboard.press("Escape");
      await page.waitForTimeout(700);
    }
  } else {
    log.planOtherDay = `gün bulunamadı: ${target}`;
  }

  saveData("tarih", log);
  await context.close();
});
