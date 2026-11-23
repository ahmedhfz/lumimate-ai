// Birden çok Google hesabı, Plan: iki hesabın etkinlikleri ajandada, etkinlik ayrıntı panelinde takvim adının altında
// hesabın e-postası (tek hesapta yok; birincil takvimin adı zaten e-posta ise tekrar edilmez), "Google Takvim'de aç"
// bağlantısında authuser, hesabı adlandıran yeniden bağlanma notu (uzun e-posta). Okuma cevapları sentetik
// (plan-data.ts › calendar: two_accounts / partial_reauth / needs_reauth / synthetic); veri yazan düğmeye basılmaz.
// Görüntüler shots/plan/coklu-*, ölçümler test-results/live-plan/olcum/coklu-*.
// Çalıştırma (yerel): LIVE_BASE_URL=http://localhost:3001 npx playwright test --config tests/live/playwright.config.ts
//   audit/plan/coklu-hesap.spec.ts --workers 2

import type { Page } from "@playwright/test";
import { expect, test } from "../../fixtures.ts";
import { hideDevOverlay } from "../ayarlar/kit.ts";
import { VIEWPORTS, openContext, saveData, settle, shot, type Theme } from "./audit-kit.ts";
import { CALENDAR_ACCOUNT_PERSONAL, CALENDAR_ACCOUNT_WORK, TODAY, installData, type DataMode } from "./plan-data.ts";

test.use({ actionTimeout: 15_000, navigationTimeout: 60_000 });

const mask = (text: string) => text.replace(/[^\s@]+@[^\s@]+/g, "<e-posta>");

async function openPlan(browser: Parameters<typeof openContext>[0], vpId: string, theme: Theme, calendar: DataMode["calendar"], label: string) {
  const vp = VIEWPORTS[vpId];
  const ctx = await openContext(browser, vp, theme, `plan coklu ${label} ${vpId} ${theme}`);
  await hideDevOverlay(ctx.context);
  await installData(ctx.context, { tasks: "synthetic", calendar });
  const errors: string[] = [];
  ctx.page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${mask(message.text()).slice(0, 300)}`);
  });
  ctx.page.on("pageerror", (error) => errors.push(`pageerror: ${mask(String(error)).slice(0, 300)}`));
  await ctx.page.goto(`/dashboard/plan?date=${TODAY}`, { waitUntil: "domcontentloaded" });
  await ctx.page.locator("#plan-agenda-title").waitFor({ timeout: 60_000 });
  // Yükleme bitince main'den aria-busy kalkar (iskelet yerine satırlar); takvim satırları ayrı okumadır, onu da bekle.
  await ctx.page.waitForFunction(() => !document.querySelector('main[aria-busy="true"]'), undefined, { timeout: 60_000 });
  if (calendar === "two_accounts" || calendar === "synthetic" || calendar === "partial_reauth") {
    await ctx.page.locator("#plan-agenda-title").locator("xpath=ancestor::section[1]").locator("button", { hasText: "Diş hekimi" }).first().waitFor({ timeout: 30_000 });
  }
  await settle(ctx.page, 1000);
  return { ...ctx, vp, errors };
}

function eventButton(page: Page, title: string) {
  return page.locator("#plan-agenda-title").locator("xpath=ancestor::section[1]").locator("button", { hasText: title }).first();
}

/** Açık etkinlik panelinin bilgi kutusu ve bağlantısı. */
async function sheetFacts(page: Page) {
  return page.evaluate(() => {
    const sheet = document.querySelector<HTMLElement>('section[role="dialog"][data-state="open"]');
    if (!sheet) return null;
    const facts = Array.from(sheet.querySelectorAll("dl > div")).map((row) => {
      const dd = row.querySelector("dd");
      const sub = dd?.querySelector("span");
      const value = dd ? Array.from(dd.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent).join("") : "";
      return {
        label: row.querySelector("dt")?.textContent ?? "",
        value: value.replace(/[^\s@]+@[^\s@]+/g, "<e-posta>"),
        sub: sub ? (sub.textContent ?? "").replace(/[^\s@]+@[^\s@]+/g, "<e-posta>") : null,
        overflowX: dd ? dd.scrollWidth > dd.clientWidth + 1 : null,
      };
    });
    const link = sheet.querySelector<HTMLAnchorElement>("a[href]");
    const r = sheet.getBoundingClientRect();
    return {
      facts,
      authuser: link ? new URL(link.href).searchParams.get("authuser") : null,
      sheetOverflowX: sheet.scrollWidth > sheet.clientWidth + 1,
      docOverflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      rect: { w: Math.round(r.width), h: Math.round(r.height) },
    };
  });
}

async function openEvent(page: Page, title: string) {
  const button = eventButton(page, title);
  await button.scrollIntoViewIfNeeded();
  await button.click();
  await page.locator('section[role="dialog"][data-state="open"]').waitFor();
  await page.waitForTimeout(800);
}

async function closeEvent(page: Page) {
  await page.keyboard.press("Escape");
  await page.locator('section[role="dialog"][data-state="open"]').waitFor({ state: "detached", timeout: 5_000 }).catch(() => undefined);
  await page.waitForTimeout(500);
}

const TWO_COMBOS: [string, Theme][] = [
  ["393", "acik"],
  ["393", "koyu"],
  ["360", "acik"],
  ["1280", "acik"],
];

for (const [vpId, theme] of TWO_COMBOS) {
  test(`Plan iki hesap ${vpId} ${theme}`, async ({ browser }) => {
    test.setTimeout(300_000);
    const { context, page, vp, errors } = await openPlan(browser, vpId, theme, "two_accounts", "iki");
    const store: Record<string, unknown> = {};
    const agenda = page.locator("#plan-agenda-title").locator("xpath=ancestor::section[1]");
    await agenda.scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await shot(page, "coklu-iki-ajanda", vp, theme);
    store.agendaRows = await agenda.evaluate((section) =>
      Array.from(section.querySelectorAll("li")).map((li) => {
        const meta = li.querySelector<HTMLElement>("[class*='metaText']");
        return {
          text: (li as HTMLElement).innerText.replace(/[^\s@]+@[^\s@]+/g, "<e-posta>").replace(/\s+/g, " ").trim().slice(0, 120),
          metaClamped: meta ? meta.scrollHeight > meta.clientHeight + 1 : null,
        };
      }),
    );
    store.docOverflowX = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);

    // İş hesabının birincil takvimi (adı e-posta): e-posta ayrıca yazılmaz; authuser iş hesabı.
    await openEvent(page, "Sprint planlama");
    store.workPrimary = await sheetFacts(page);
    await shot(page, "coklu-iki-panel-birincil", vp, theme);
    await closeEvent(page);
    // İş hesabındaki paylaşılan takvim (aynı kimlik kişisel hesapta da var): takvim adı + altında iş e-postası.
    await openEvent(page, "Aile yemeği");
    store.workShared = await sheetFacts(page);
    await shot(page, "coklu-iki-panel-paylasilan", vp, theme);
    await closeEvent(page);
    // Kişisel hesabın etkinliği (konumlu, uzun başlık): takvim adı + altında kişisel e-posta.
    await openEvent(page, "Diş hekimi");
    store.personal = await sheetFacts(page);
    await shot(page, "coklu-iki-panel-kisisel", vp, theme);
    await closeEvent(page);

    store.console = errors;
    saveData(`coklu-iki-${vpId}-${theme}.json`, store);

    const shared = store.workShared as Awaited<ReturnType<typeof sheetFacts>>;
    const primary = store.workPrimary as Awaited<ReturnType<typeof sheetFacts>>;
    const personal = store.personal as Awaited<ReturnType<typeof sheetFacts>>;
    expect(shared?.facts[0]?.sub, "paylaşılan takvimde hesap e-postası").toBe("<e-posta>");
    expect(shared?.authuser).toBe(CALENDAR_ACCOUNT_WORK.email);
    expect(primary?.facts[0]?.sub ?? null, "birincil takvimde e-posta tekrar edilmez").toBeNull();
    expect(personal?.authuser).toBe(CALENDAR_ACCOUNT_PERSONAL.email);
    expect(store.docOverflowX).toBe(false);
    await context.close();
  });
}

test("Plan tek hesap: panelde e-posta yok 393 acik", async ({ browser }) => {
  test.setTimeout(240_000);
  const { context, page, vp, errors } = await openPlan(browser, "393", "acik", "synthetic", "tek");
  await openEvent(page, "Diş hekimi");
  const facts = await sheetFacts(page);
  await shot(page, "coklu-tek-panel", vp, "acik");
  saveData("coklu-tek-393-acik.json", { facts, console: errors });
  expect(facts?.facts[0]?.sub ?? null).toBeNull();
  await context.close();
});

const NOTE_COMBOS: [DataMode["calendar"], string, Theme][] = [
  ["partial_reauth", "393", "acik"],
  ["partial_reauth", "393", "koyu"],
  ["partial_reauth", "360", "acik"],
  ["partial_reauth", "1280", "acik"],
  ["needs_reauth", "393", "acik"],
  ["needs_reauth", "393", "koyu"],
];

for (const [mode, vpId, theme] of NOTE_COMBOS) {
  test(`Plan yeniden bağlanma notu ${mode} ${vpId} ${theme}`, async ({ browser }) => {
    test.setTimeout(240_000);
    const { context, page, vp, errors } = await openPlan(browser, vpId, theme, mode, String(mode));
    const link = page.locator("main a", { hasText: /^Ayarlar$/ }).first();
    await link.waitFor({ timeout: 20_000 });
    await link.scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy(0, 160));
    await page.waitForTimeout(500);
    await shot(page, `coklu-not-${mode}`, vp, theme);
    const note = await link.evaluate((a) => {
      const p = a.closest("p");
      const nav = document.querySelector("nav[aria-label='Ana menü']");
      const pr = p?.getBoundingClientRect();
      const ar = a.getBoundingClientRect();
      const nr = nav && getComputedStyle(nav).display !== "none" ? nav.getBoundingClientRect() : null;
      return {
        text: (p?.innerText ?? "").replace(/[^\s@]+@[^\s@]+/g, "<e-posta>"),
        overflowX: p ? p.scrollWidth > p.clientWidth + 1 : null,
        noteRight: pr ? Math.round(pr.right) : null,
        vw: window.innerWidth,
        linkH: Math.round(ar.height),
        linkBottomVsNavTop: nr ? Math.round(nr.top - ar.bottom) : null,
        docOverflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      };
    });
    saveData(`coklu-not-${mode}-${vpId}-${theme}.json`, { note, console: errors });
    expect(note.docOverflowX).toBe(false);
    expect(note.overflowX).toBe(false);
    await context.close();
  });
}
