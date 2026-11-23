// Birden çok Google hesabı, ek durumlar: "Varsayılan yap"ın meşgul hâli ve toast'ı (PATCH yazma kalkanında yutulur,
// sahte 200 döner; istemci yerel yedekle varsayılanı değiştirir), çift dokunuşun tek istek atması, panel kapanınca
// odağın açan düğmeye dönmesi ve OAuth dönüş toast'ları (?calendar=<sonuç>[&account=<id>] ile sayfa açılarak; Google'a
// gidilmez). Okuma cevapları sahte (fakes.ts › CalendarScenario). Konsol hataları her testte toplanır.
// Görüntüler shots/ayarlar/coklu-ek-*, ölçümler test-results/live-ayarlar/olcum/91-*.
// Çalıştırma (yerel): LIVE_BASE_URL=http://localhost:3001 npx playwright test --config tests/live/playwright.config.ts
//   audit/ayarlar/91-coklu-hesap-ek.spec.ts --workers 2

import type { BrowserContext, Page } from "@playwright/test";
import { expect, test } from "../../fixtures.ts";
import {
  type CalendarScenario,
  fakeCalendarConnection,
  fakeCalendarFeed,
  fakeCalendarList,
  fakePersonalApiKeys,
  fakeUsage,
  fakeWeatherLocation,
} from "./fakes.ts";
import { VIEWPORTS, closeSheet, fakeRead, fakeReadRpc, openAudit, saveData, shieldSummary, shot, waitAiReady, waitSheet, type Theme } from "./kit.ts";

test.use({ actionTimeout: 15_000, navigationTimeout: 45_000 });

const CALENDAR = "**/api/integrations/google-calendar";

async function installFakes(context: BrowserContext, scenario: CalendarScenario) {
  await fakeRead(context, CALENDAR, fakeCalendarConnection(scenario));
  await fakeRead(context, `${CALENDAR}/calendars`, fakeCalendarList(scenario), { methods: ["POST"] });
  // Ayarlar etkinlik okumaz; yine de gerçek Google'a gidilmesin (salt-okunur POST kalkandan geçerdi).
  await fakeRead(context, `${CALENDAR}/events`, { enabled: true, status: "active", accounts: [], calendars: [], events: [] }, { methods: ["POST"] });
  await fakeReadRpc(context, "get_calendar_feed", fakeCalendarFeed());
  await fakeReadRpc(context, "list_personal_api_keys", fakePersonalApiKeys());
  await fakeRead(context, "**/api/weather/location", fakeWeatherLocation());
  await fakeRead(context, "**/api/ai/usage", fakeUsage(3));
}

function collectConsole(page: Page) {
  const errors: string[] = [];
  const mask = (text: string) => text.replace(/[^\s@]+@[^\s@]+/g, "<e-posta>").slice(0, 300);
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${mask(message.text())}`);
  });
  page.on("pageerror", (error) => errors.push(`pageerror: ${mask(String(error))}`));
  return errors;
}

async function openSettings(page: Page, query = "") {
  await page.goto(`/dashboard/settings?tab=ai-memory${query}`, { waitUntil: "domcontentloaded" });
  await waitAiReady(page);
  const section = page.locator('section[aria-labelledby="settings-ai-connections"]');
  await section.waitFor({ timeout: 60_000 });
  return section;
}

/** Açık toast'ın metni ve kutusu (görünür değilse null). */
async function toastInfo(page: Page) {
  return page.evaluate(() => {
    const toast = document.querySelector<HTMLElement>('.lm-toast[data-state="open"]');
    if (!toast) return null;
    const r = toast.getBoundingClientRect();
    const text = toast.querySelector<HTMLElement>(".lm-toast-text");
    const buttons = Array.from(toast.querySelectorAll("button")).map((b) => (b.getAttribute("aria-label") || b.textContent || "").trim());
    return {
      text: (text?.innerText ?? "").replace(/[^\s@]+@[^\s@]+/g, "<e-posta>"),
      rect: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
      overflowX: text ? text.scrollWidth > text.clientWidth + 1 : null,
      buttons,
      vw: window.innerWidth,
    };
  });
}

const SECOND = fakeCalendarConnection("two").accounts[1];
const FIRST = fakeCalendarConnection("two").accounts[0];

for (const [vpId, theme] of [
  ["393", "acik"],
  ["393", "koyu"],
] as [string, Theme][]) {
  test(`varsayılan yap meşgul + toast ${vpId} ${theme}`, async ({ browser }) => {
    test.setTimeout(240_000);
    const vp = VIEWPORTS[vpId];
    const { context, page, shield } = await openAudit(browser, vp, theme, `coklu-ek-varsayilan-${vpId}-${theme}`);
    await installFakes(context, "two");
    // PATCH kalkana düşmeden önce bekletilir (meşgul hâli görünsün); sonra fallback → kalkan sahte 200 döner.
    let patches = 0;
    await context.route(CALENDAR, async (route) => {
      if (route.request().method() !== "PATCH") return route.fallback();
      patches += 1;
      await new Promise((resolve) => setTimeout(resolve, 2500));
      return route.fallback();
    });
    const errors = collectConsole(page);
    const store: Record<string, unknown> = {};
    const section = await openSettings(page);
    await section.scrollIntoViewIfNeeded();

    const makeDefault = page.getByRole("button", { name: `Varsayılan yap: ${SECOND.email}` });
    await makeDefault.scrollIntoViewIfNeeded();
    // Çift dokunuş: ikinci dokunuş meşgul düğmede yutulmalı (tek PATCH).
    await makeDefault.click();
    await makeDefault.click({ force: true }).catch(() => undefined);
    await page.waitForTimeout(400);
    store.busy = await makeDefault.evaluate((el) => ({ ariaBusy: el.getAttribute("aria-busy"), spinner: Boolean(el.querySelector(".lm-spin")) }));
    await shot(page, "coklu-ek-varsayilan-mesgul", vp, theme);

    await page.locator('.lm-toast[data-state="open"]').waitFor({ timeout: 15_000 });
    await page.waitForTimeout(500);
    store.toast = await toastInfo(page);
    // Odak: aynı yerde kalan birincil düğmede (artık "Kaldır") kalmalı.
    store.focusAfter = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      return el ? { tag: el.tagName.toLowerCase(), label: (el.getAttribute("aria-label") ?? el.innerText).replace(/[^\s@]+@[^\s@]+/g, "<e-posta>") } : null;
    });
    store.rows = await page.evaluate(() =>
      Array.from(document.querySelectorAll('ul[aria-label="Bağlı Google hesapları"] > li')).map((li) =>
        (li as HTMLElement).innerText.replace(/[^\s@]+@[^\s@]+/g, "<e-posta>").replace(/\s+/g, " ").trim(),
      ),
    );
    await shot(page, "coklu-ek-varsayilan-toast", vp, theme);
    store.patches = patches;
    store.shield = shieldSummary(shield);
    store.console = errors;
    saveData(`91-varsayilan-${vpId}-${theme}.json`, store);

    expect(patches, "çift dokunuş tek PATCH atmalı").toBe(1);
    expect(shield.blocked.some((entry) => entry.method === "PATCH" && new URL(entry.url).pathname === "/api/integrations/google-calendar")).toBe(true);
    await context.close();
  });
}

test("panel kapanınca odak açan düğmeye döner 393 acik", async ({ browser }) => {
  test.setTimeout(240_000);
  const vp = VIEWPORTS["393"];
  const { context, page } = await openAudit(browser, vp, "acik", "coklu-ek-odak");
  await installFakes(context, "three");
  const errors = collectConsole(page);
  await openSettings(page);
  const results: Record<string, unknown> = {};
  const openers = [
    `Kaldır: ${SECOND.email}`,
    `Yeniden bağla: ${fakeCalendarConnection("three").accounts[2].email}`,
    `İzin ver: Google Görevler, ${SECOND.email}`,
    "Plan ve Bugün'deki takvimleri seç",
  ];
  for (const name of openers) {
    const opener = page.getByRole("button", { name, exact: true });
    await opener.scrollIntoViewIfNeeded();
    await opener.click();
    await waitSheet(page);
    await closeSheet(page);
    results[name.replace(/[^\s@:,]+@[^\s@,]+/g, "<e-posta>")] = await opener.evaluate((el) => el === document.activeElement);
  }
  saveData("91-odak.json", { results, console: errors });
  for (const [name, focused] of Object.entries(results)) expect(focused, `odak dönmedi: ${name}`).toBe(true);
  await context.close();
});

type ReturnCase = { id: string; scenario: CalendarScenario; query: string; vp: string; theme: Theme; retry?: boolean };

const RETURNS: ReturnCase[] = [
  { id: "connected-gorevsiz", scenario: "two", query: `&calendar=connected&account=${SECOND.id}`, vp: "393", theme: "acik" },
  { id: "connected-uzun", scenario: "two", query: `&calendar=connected&account=${FIRST.id}`, vp: "393", theme: "acik" },
  { id: "connected-uzun", scenario: "two", query: `&calendar=connected&account=${FIRST.id}`, vp: "393", theme: "koyu" },
  { id: "connected-uzun", scenario: "two", query: `&calendar=connected&account=${FIRST.id}`, vp: "360", theme: "acik" },
  { id: "limit_reached", scenario: "three", query: "&calendar=limit_reached", vp: "393", theme: "acik" },
  { id: "scope_missing", scenario: "two", query: "&calendar=scope_missing", vp: "393", theme: "acik", retry: true },
  { id: "scope_missing", scenario: "two", query: "&calendar=scope_missing", vp: "393", theme: "koyu" },
  { id: "denied", scenario: "active", query: "&calendar=denied", vp: "393", theme: "acik" },
  { id: "error", scenario: "none", query: "&calendar=error", vp: "393", theme: "acik", retry: true },
  { id: "account_mismatch", scenario: "active", query: "&calendar=account_mismatch", vp: "393", theme: "acik" },
  { id: "connected-uzun", scenario: "two", query: `&calendar=connected&account=${FIRST.id}`, vp: "1280", theme: "acik" },
];

for (const item of RETURNS) {
  test(`dönüş toast'ı ${item.id} ${item.vp} ${item.theme}`, async ({ browser }) => {
    test.setTimeout(240_000);
    const vp = VIEWPORTS[item.vp];
    const { context, page, shield } = await openAudit(browser, vp, item.theme, `coklu-ek-donus-${item.id}-${item.vp}-${item.theme}`);
    await installFakes(context, item.scenario);
    const errors = collectConsole(page);
    // Düğmesiz toast 5 sn görünür: AI sekmesinin diğer okumalarını beklemeden toast'ı bekle, görününce üstüne gel
    // (üzerindeyken süre durur) ki görüntü alınabilsin.
    await page.goto(`/dashboard/settings?tab=ai-memory${item.query}`, { waitUntil: "domcontentloaded" });
    const toast = page.locator('.lm-toast[data-state="open"]');
    await toast.waitFor({ timeout: 60_000 });
    await toast.hover().catch(() => undefined);
    await page.waitForTimeout(500);
    const store: Record<string, unknown> = { toast: await toastInfo(page), search: await page.evaluate(() => window.location.search) };
    await shot(page, `coklu-ek-donus-${item.id}`, vp, item.theme);
    if (item.retry) {
      await page.locator('.lm-toast[data-state="open"]').getByRole("button", { name: /Tekrar dene/ }).click();
      await waitSheet(page);
      store.retrySheet = await page.evaluate(() => document.querySelector('section[role="dialog"][data-state="open"] h2')?.textContent ?? null);
      await shot(page, `coklu-ek-donus-${item.id}-tekrar`, vp, item.theme);
      await closeSheet(page);
    }
    store.shield = shieldSummary(shield);
    store.console = errors;
    saveData(`91-donus-${item.id}-${item.vp}-${item.theme}.json`, store);
    // Parametreler URL'den silinir (yenileyince toast tekrar çıkmaz); tab korunur.
    expect(String(store.search)).not.toContain("calendar=");
    await context.close();
  });
}
