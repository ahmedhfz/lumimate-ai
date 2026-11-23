// Okuma hatası ve yükleniyor durumları (393 açık): AI sekmesindeki bütün okumalar hata döner / geç cevap verir; Genel'de
// bildirim tercihleri okunamaz / yükleniyor. Yalnız okuma cevapları değiştirilir.

import type { BrowserContext } from "@playwright/test";
import { test } from "../../fixtures.ts";
import { VIEWPORTS, fakeRead, fakeReadRpc, measure, openAudit, saveData, settle, shieldSummary, shot } from "./kit.ts";

test.use({ actionTimeout: 15_000, navigationTimeout: 45_000 });

async function hang(context: BrowserContext, pattern: string, methods: string[]) {
  await context.route(pattern, async (route) => {
    if (!methods.includes(route.request().method())) return route.fallback();
    // Cevap bilerek gecikir (iskelet/yükleniyor görünümü); context kapanınca istek iptal olur.
    await new Promise((resolve) => setTimeout(resolve, 60_000));
    await route.abort().catch(() => undefined);
  });
}

test("AI sekmesi okuma hataları 393 açık", async ({ browser }) => {
  test.setTimeout(180_000);
  const vp = VIEWPORTS["393"];
  const { context, page, shield } = await openAudit(browser, vp, "acik", "durum-hata-393");
  await fakeRead(context, "**/api/user-preferences", { error: "x" }, { status: 500 });
  await fakeRead(context, "**/api/integrations/google-calendar", { error: "x" }, { status: 500 });
  await fakeRead(context, "**/api/weather/location", { error: "x" }, { status: 500 });
  await fakeRead(context, "**/api/ai/memory", { error: "Bellek yüklenemedi." }, { status: 500 });
  await fakeRead(context, "**/api/ai/usage", { error: "x" }, { status: 500 });
  await fakeReadRpc(context, "get_calendar_feed", { code: "XX000", message: "denetim", details: null, hint: null }, 400);
  await fakeReadRpc(context, "list_personal_api_keys", { code: "XX000", message: "denetim", details: null, hint: null }, 400);
  await page.goto("/dashboard/settings?tab=ai-memory", { waitUntil: "domcontentloaded" });
  await settle(page, 3000);
  await shot(page, "ai-hatalar-ilk", vp, "acik");
  await shot(page, "ai-hatalar-tam", vp, "acik", { full: true });
  const metrics = await measure(page, { scope: "page" });
  saveData("60-ai-hatalar-393.json", { metrics, shield: shieldSummary(shield) });
  await context.close();
});

test("AI sekmesi yükleniyor 393 açık", async ({ browser }) => {
  test.setTimeout(180_000);
  const vp = VIEWPORTS["393"];
  const { context, page } = await openAudit(browser, vp, "acik", "durum-yukleniyor-393");
  for (const pattern of ["**/api/user-preferences", "**/api/integrations/google-calendar", "**/api/weather/location", "**/api/ai/memory", "**/api/ai/usage"]) {
    await hang(context, pattern, ["GET"]);
  }
  await hang(context, "**/rest/v1/rpc/get_calendar_feed*", ["POST"]);
  await hang(context, "**/rest/v1/rpc/list_personal_api_keys*", ["POST"]);
  await page.goto("/dashboard/settings?tab=ai-memory", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(3500);
  await shot(page, "ai-yukleniyor-ilk", vp, "acik");
  await shot(page, "ai-yukleniyor-tam", vp, "acik", { full: true });
  const metrics = await measure(page, { scope: "page" });
  saveData("60-ai-yukleniyor-393.json", { metrics });
  await context.close();
});

test("bildirim tercihleri okunamadı ve yükleniyor 393 açık", async ({ browser }) => {
  test.setTimeout(180_000);
  const vp = VIEWPORTS["393"];
  {
    const { context, page } = await openAudit(browser, vp, "acik", "durum-bildirim-hata-393", { push: "on" });
    await fakeReadRpc(context, "get_notification_settings", { code: "XX000", message: "denetim", details: null, hint: null }, 400);
    await page.goto("/dashboard/settings", { waitUntil: "domcontentloaded" });
    await settle(page, 2500);
    await page.locator("#settings-notifications").evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 90));
    await page.waitForTimeout(400);
    await shot(page, "bildirim-hata", vp, "acik");
    saveData("60-bildirim-hata-393.json", { metrics: await measure(page, { scope: "page" }) });
    await context.close();
  }
  {
    const { context, page } = await openAudit(browser, vp, "acik", "durum-bildirim-yukleniyor-393", { push: "on" });
    await hang(context, "**/rest/v1/rpc/get_notification_settings*", ["POST"]);
    await page.goto("/dashboard/settings", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(3500);
    await page.locator("#settings-notifications").evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 90));
    await page.waitForTimeout(400);
    await shot(page, "bildirim-yukleniyor", vp, "acik");
    await context.close();
  }
});
