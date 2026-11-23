// Uzun değerler ve gerçek veride olmayan dolu durumlar (yalnız OKUMA cevapları sahte; içerik uydurma):
// uzun ad (profiles GET), uzun e-posta (profil panelinde DOM'a yazılarak; e-posta oturumdan gelir, okuma isteği yok),
// Google Takvim bağlı + uzun hesap e-postası, 12 takvimli seçim paneli (salt-okunur POST), takvim adresi açık, hava
// durumu şehri seçili, üç kişisel API anahtarı, AI hakkı azalmış/dolmuş ve "yeniden bağlanmalı" durumu.
// Satır içi onaylar yalnız açılır ("Yeni adres al" → Vazgeç, "İptal et" → Vazgeç); onaylayan düğmelere basılmaz.

import type { BrowserContext, Page } from "@playwright/test";
import { test } from "../../fixtures.ts";
import {
  LONG_EMAIL,
  type CalendarScenario,
  fakeCalendarConnection,
  fakeCalendarFeed,
  fakeCalendarList,
  fakePersonalApiKeys,
  fakeProfileRow,
  fakeUsage,
  fakeWeatherLocation,
} from "./fakes.ts";
import {
  OPEN_SHEET,
  VIEWPORTS,
  bottomClearance,
  closeSheet,
  fakeRead,
  fakeReadRpc,
  measure,
  openAudit,
  saveData,
  scrollSheetToEnd,
  settingsLayout,
  settle,
  shieldSummary,
  shot,
  waitAiReady,
  waitSheet,
  type Theme,
  type ViewportSpec,
} from "./kit.ts";

test.use({ actionTimeout: 15_000, navigationTimeout: 45_000 });

const COMBOS: [string, Theme][] = [
  ["393", "acik"],
  ["360", "acik"],
  ["412", "acik"],
  ["768", "acik"],
  ["1280", "acik"],
  ["393", "koyu"],
];

async function installFakes(context: BrowserContext, calendar: CalendarScenario, usageRemaining: number) {
  // profiles: PostgREST GET; maybeSingle/single Accept başlığına göre nesne ya da dizi döner.
  await context.route("**/rest/v1/profiles*", async (route) => {
    const request = route.request();
    if (request.method() !== "GET") return route.fallback();
    const origin = request.headers().origin;
    const single = /vnd\.pgrst\.object/.test(request.headers().accept ?? "");
    await route.fulfill({
      status: 200,
      contentType: "application/json; charset=utf-8",
      headers: origin ? { "access-control-allow-origin": origin, "access-control-allow-credentials": "true" } : {},
      body: JSON.stringify(single ? fakeProfileRow() : [fakeProfileRow()]),
    });
  });
  await fakeRead(context, "**/api/integrations/google-calendar", fakeCalendarConnection(calendar));
  await fakeRead(context, "**/api/integrations/google-calendar/calendars", fakeCalendarList(calendar), { methods: ["POST"] });
  await fakeReadRpc(context, "get_calendar_feed", fakeCalendarFeed());
  await fakeReadRpc(context, "list_personal_api_keys", fakePersonalApiKeys());
  await fakeRead(context, "**/api/weather/location", fakeWeatherLocation());
  await fakeRead(context, "**/api/ai/usage", fakeUsage(usageRemaining));
}

async function sheetShots(page: Page, name: string, vp: ViewportSpec, theme: Theme, store: Record<string, unknown>) {
  await waitSheet(page);
  await shot(page, `${name}-ilk`, vp, theme);
  const first = await measure(page, { scope: "sheet" });
  let end: unknown = null;
  if ((first.sheet as { scrollable?: boolean } | null)?.scrollable) {
    await scrollSheetToEnd(page);
    await shot(page, `${name}-son`, vp, theme);
    end = await measure(page, { scope: "sheet" });
  }
  store[name] = { first, end };
}

for (const [vpId, theme] of COMBOS) {
  test(`uzun değerler ${vpId} ${theme}`, async ({ browser }) => {
    test.setTimeout(420_000);
    const vp = VIEWPORTS[vpId];
    const { context, page, shield } = await openAudit(browser, vp, theme, `uzun-${vpId}-${theme}`);
    await installFakes(context, "active", 1);
    const store: Record<string, unknown> = {};

    await page.goto("/dashboard/settings", { waitUntil: "domcontentloaded" });
    await settle(page, 2000);
    await shot(page, "genel-uzun-ad-ilk", vp, theme);
    store.genel = await measure(page, { scope: "page" });

    // Profil paneli: uzun ad (sahte okuma) + uzun e-posta (DOM'a yazıldı: simülasyon).
    await page.getByRole("button", { name: /profili düzenle/ }).click();
    await waitSheet(page);
    store.emailInjected = await page.evaluate((email) => {
      const sheet = document.querySelector(".lm-sheet[data-state='open']");
      const node = Array.from(sheet?.querySelectorAll("span") ?? []).find((el) => el.children.length === 0 && /@/.test(el.textContent ?? ""));
      if (!node) return false;
      node.textContent = email;
      return true;
    }, LONG_EMAIL);
    await page.waitForTimeout(300);
    await sheetShots(page, "profil-uzun", vp, theme, store);
    await closeSheet(page);

    // AI sekmesi: bağlantılar dolu
    await page.getByRole("button", { name: "AI", exact: true }).click();
    await settle(page, 1200);
    await waitAiReady(page);
    await shot(page, "ai-dolu-ilk", vp, theme);
    await shot(page, "ai-dolu-tam", vp, theme, { full: true });
    store.ai = await measure(page, { scope: "page" });
    store.aiLayout = await settingsLayout(page);
    store.aiBottom = await bottomClearance(page);

    // Plan ve Bugün takvim seçimi (12 takvim, uzun adlar)
    await page.getByRole("button", { name: "Plan ve Bugün'deki takvimleri seç" }).click();
    await sheetShots(page, "gtakvim-takvimler", vp, theme, store);
    await closeSheet(page);

    // Hesabı kaldırma onayı (yalnız açılır; onaylanmaz). Tek hesapta "Kaldır" satırın birincil düğmesidir.
    await page.getByRole("button", { name: /^Kaldır: / }).first().click();
    await sheetShots(page, "gtakvim-kes", vp, theme, store);
    await closeSheet(page);

    // Takvim adresi açık: Yönet paneli + "Yeni adres al" satır içi onayı (Vazgeç)
    await page.getByRole("button", { name: "Takvim adresini yönet" }).click();
    await sheetShots(page, "takvim-adresi-yonet", vp, theme, store);
    {
      const sheet = page.locator(OPEN_SHEET);
      await page.evaluate((selector) => {
        const node = document.querySelector<HTMLElement>(selector);
        if (node) node.scrollTop = 0;
      }, OPEN_SHEET);
      await sheet.getByRole("button", { name: "Yeni adres al", exact: true }).first().click();
      await page.waitForTimeout(500);
      await shot(page, "takvim-adresi-yenile-onay", vp, theme);
      store.adresOnay = await measure(page, { scope: "sheet" });
      await sheet.locator('[role="group"][aria-label="Yeni adres alınsın mı?"]').getByRole("button", { name: "Vazgeç", exact: true }).click();
      await page.waitForTimeout(400);
    }
    await closeSheet(page);

    // Hava durumu: şehir seçili paneli
    await page.getByRole("button", { name: /^Hava durumu şehrini değiştir/ }).click();
    await sheetShots(page, "hava-secili", vp, theme, store);
    await closeSheet(page);

    // Ana ekran kısayolları: üç anahtar + "İptal et" satır içi onayı (Vazgeç)
    await page.getByRole("button", { name: "Ana ekran kısayollarını yönet" }).click();
    await sheetShots(page, "kisayol-anahtarlar", vp, theme, store);
    {
      const sheet = page.locator(OPEN_SHEET);
      await page.evaluate((selector) => {
        const node = document.querySelector<HTMLElement>(selector);
        if (node) node.scrollTop = 0;
      }, OPEN_SHEET);
      await sheet.getByRole("button", { name: /^İptal et: Telefonum/ }).click();
      await page.waitForTimeout(500);
      await shot(page, "kisayol-iptal-onay", vp, theme);
      store.kisayolOnay = await measure(page, { scope: "sheet" });
      await sheet.locator('[role="group"][aria-label$="iptal edilsin mi?"]').getByRole("button", { name: "Vazgeç", exact: true }).click();
      await page.waitForTimeout(400);
    }
    await closeSheet(page);

    store.shield = shieldSummary(shield);
    saveData(`40-uzun-${vpId}-${theme}.json`, store);
    await context.close();
  });
}

for (const vpId of ["360", "393"]) {
  test(`yeniden bağlanmalı + AI hakkı doldu ${vpId} açık`, async ({ browser }) => {
    test.setTimeout(180_000);
    const vp = VIEWPORTS[vpId];
    const { context, page, shield } = await openAudit(browser, vp, "acik", `reauth-${vpId}`);
    await installFakes(context, "needs_reauth", 0);
    await page.goto("/dashboard/settings?tab=ai-memory", { waitUntil: "domcontentloaded" });
    await settle(page, 1200);
    await waitAiReady(page);
    await shot(page, "ai-reauth-doldu-ilk", vp, "acik");
    await page.locator("#settings-ai-connections").evaluate((el) => {
      const top = el.getBoundingClientRect().top;
      window.scrollBy(0, top - 90);
    });
    await page.waitForTimeout(400);
    await shot(page, "ai-reauth-baglantilar", vp, "acik");
    const metrics = await measure(page, { scope: "page" });
    saveData(`40-reauth-${vpId}.json`, { metrics, shield: shieldSummary(shield) });
    await context.close();
  });
}
