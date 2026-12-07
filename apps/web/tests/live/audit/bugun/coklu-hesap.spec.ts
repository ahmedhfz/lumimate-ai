// Birden çok Google hesabı, Bugün: "Takvimde" bölümü iki hesabın etkinliklerini birlikte sıralar; etkinlik ayrıntı
// panelinde takvim adının altında hesabın e-postası (birincil takvimin adı e-posta ise tekrar edilmez), "Google
// Takvim'de aç" authuser=<e-posta>. Tek hesapta panelde e-posta yok. Okuma cevapları uydurma (data.ts ›
// CALENDAR_TWO_ACCOUNTS / CALENDAR_ACTIVE); yazmalar kalkanda.
// Görüntüler shots/bugun/coklu-*, ölçümler test-results/live-bugun-olcum/coklu-*.
// Çalıştırma (yerel): LIVE_BASE_URL=http://localhost:3001 npx playwright test --config tests/live/playwright.config.ts
//   audit/bugun/coklu-hesap.spec.ts --workers 2

import type { Page } from "@playwright/test";
import { expect, test } from "../../fixtures.ts";
import { hideDevOverlay } from "../ayarlar/kit.ts";
import { AFTERNOON, CALENDAR_ACCOUNT_PERSONAL, CALENDAR_ACCOUNT_WORK, CALENDAR_ACTIVE, CALENDAR_TWO_ACCOUNTS, FULL_DAY } from "./data.ts";
import { openScenario, saveJson, settle, shot, type Theme, type Width } from "./lib.ts";

test.use({ actionTimeout: 15_000, navigationTimeout: 60_000 });

/** 15:50: biten saatli etkinlikler düşer, iş hesabının paylaşılan takvimindeki "Haftalık rapor" ilk üçe girer. */
const LATE_AFTERNOON = new Date("2026-11-22T15:50:00+03:00");

async function sheetFacts(page: Page) {
  return page.evaluate(() => {
    const sheet = document.querySelector<HTMLElement>('section[role="dialog"][data-state="open"]');
    if (!sheet) return null;
    const mask = (text: string) => text.replace(/[^\s@]+@[^\s@]+/g, "<e-posta>");
    const facts = Array.from(sheet.querySelectorAll("dl > div")).map((row) => {
      const dd = row.querySelector("dd");
      const sub = dd?.querySelector("span");
      return {
        label: row.querySelector("dt")?.textContent ?? "",
        value: mask(dd ? Array.from(dd.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent).join("") : ""),
        sub: sub ? mask(sub.textContent ?? "") : null,
        overflowX: dd ? dd.scrollWidth > dd.clientWidth + 1 : null,
      };
    });
    const link = sheet.querySelector<HTMLAnchorElement>("a[href]");
    return {
      facts,
      authuser: link ? new URL(link.href).searchParams.get("authuser") : null,
      docOverflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  });
}

async function openTodayEvent(page: Page, title: string) {
  const button = page.locator('section[aria-label="Bugün takvimde"] button').filter({ hasText: title }).first();
  await button.scrollIntoViewIfNeeded();
  await button.click();
  await page.locator('section[role="dialog"][data-state="open"]').waitFor();
  await page.waitForTimeout(800);
}

async function closeSheet(page: Page) {
  await page.keyboard.press("Escape");
  await page.locator('section[role="dialog"][data-state="open"]').waitFor({ state: "detached", timeout: 5_000 }).catch(() => undefined);
  await page.waitForTimeout(500);
}

function collect(page: Page) {
  const errors: string[] = [];
  const mask = (text: string) => text.replace(/[^\s@]+@[^\s@]+/g, "<e-posta>").slice(0, 300);
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${mask(message.text())}`);
  });
  page.on("pageerror", (error) => errors.push(`pageerror: ${mask(String(error))}`));
  return errors;
}

const COMBOS: [Width, Theme][] = [
  ["393", "acik"],
  ["393", "koyu"],
  ["360", "acik"],
  ["1280", "acik"],
];

for (const [width, theme] of COMBOS) {
  test(`Bugün iki hesap ${width} ${theme}`, async ({ browser }) => {
    test.setTimeout(300_000);
    const store: Record<string, unknown> = {};

    // 14:30: iş hesabının birincil takvimindeki "Müşteri görüşmesi" sürüyor.
    {
      const s = await openScenario(browser, width, theme, "coklu-iki", { clock: AFTERNOON, tasks: FULL_DAY, calendar: CALENDAR_TWO_ACCOUNTS });
      await hideDevOverlay(s.context);
      const errors = collect(s.page);
      await s.page.goto("/dashboard/today", { waitUntil: "domcontentloaded" });
      const section = s.page.locator('section[aria-label="Bugün takvimde"]');
      await section.waitFor({ timeout: 60_000 });
      await settle(s.page, 1500);
      await section.scrollIntoViewIfNeeded();
      await s.page.waitForTimeout(400);
      await shot(s.page, "coklu-iki-takvimde", width, theme);
      store.rows = await section.evaluate((el) =>
        Array.from(el.querySelectorAll("li")).map((li) => (li as HTMLElement).innerText.replace(/[^\s@]+@[^\s@]+/g, "<e-posta>").replace(/\s+/g, " ").trim()),
      );
      await openTodayEvent(s.page, "Müşteri görüşmesi");
      store.workPrimary = await sheetFacts(s.page);
      await shot(s.page, "coklu-iki-panel-birincil", width, theme);
      await closeSheet(s.page);
      await openTodayEvent(s.page, "Kod incelemesi");
      store.personal = await sheetFacts(s.page);
      await shot(s.page, "coklu-iki-panel-kisisel", width, theme);
      await closeSheet(s.page);
      store.console1 = errors;
      await s.close();
    }

    // 15:50: iş hesabının paylaşılan takvimi (kişisel hesapta da aynı kimlikli takvim var): ad + iş e-postası.
    {
      const s = await openScenario(browser, width, theme, "coklu-iki-gec", { clock: LATE_AFTERNOON, tasks: FULL_DAY, calendar: CALENDAR_TWO_ACCOUNTS });
      await hideDevOverlay(s.context);
      const errors = collect(s.page);
      await s.page.goto("/dashboard/today", { waitUntil: "domcontentloaded" });
      await s.page.locator('section[aria-label="Bugün takvimde"]').waitFor({ timeout: 60_000 });
      await settle(s.page, 1500);
      await openTodayEvent(s.page, "Haftalık rapor");
      store.workShared = await sheetFacts(s.page);
      await shot(s.page, "coklu-iki-panel-paylasilan", width, theme);
      await closeSheet(s.page);
      store.console2 = errors;
      await s.close();
    }

    saveJson(`coklu-iki__${width}__${theme}`, store);
    const primary = store.workPrimary as Awaited<ReturnType<typeof sheetFacts>>;
    const personal = store.personal as Awaited<ReturnType<typeof sheetFacts>>;
    const shared = store.workShared as Awaited<ReturnType<typeof sheetFacts>>;
    expect(primary?.facts[0]?.sub ?? null, "birincil takvimde e-posta tekrar edilmez").toBeNull();
    expect(primary?.authuser).toBe(CALENDAR_ACCOUNT_WORK.email);
    expect(personal?.facts[0]?.sub).toBe("<e-posta>");
    expect(personal?.authuser).toBe(CALENDAR_ACCOUNT_PERSONAL.email);
    expect(shared?.facts[0]?.value).toBe("Ekip takvimi (iş hesabı)");
    expect(shared?.facts[0]?.sub).toBe("<e-posta>");
    expect(shared?.authuser).toBe(CALENDAR_ACCOUNT_WORK.email);
  });
}

test("Bugün tek hesap: panelde e-posta yok 393 acik", async ({ browser }) => {
  test.setTimeout(240_000);
  const s = await openScenario(browser, "393", "acik", "coklu-tek", { clock: AFTERNOON, tasks: FULL_DAY, calendar: CALENDAR_ACTIVE });
  await hideDevOverlay(s.context);
  const errors = collect(s.page);
  await s.page.goto("/dashboard/today", { waitUntil: "domcontentloaded" });
  await s.page.locator('section[aria-label="Bugün takvimde"]').waitFor({ timeout: 60_000 });
  await settle(s.page, 1500);
  await openTodayEvent(s.page, "Kod incelemesi");
  const facts = await sheetFacts(s.page);
  await shot(s.page, "coklu-tek-panel", "393", "acik");
  saveJson("coklu-tek__393__acik", { facts, console: errors });
  expect(facts?.facts[0]?.sub ?? null).toBeNull();
  await s.close();
});
