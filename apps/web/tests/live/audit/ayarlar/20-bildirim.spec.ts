// Ayarlar > Genel > Bildirimler: cihaz durumları. Headless tarayıcı bildirimi "reddedilmiş" gösterir (matris bunu çeker);
// burada izin/abonelik tarayıcı tarafında taklit edilir (hiçbir abonelik yazılmaz, anahtara basılmaz):
// - "on" + gerçek tercihler (get_notification_settings okuması olduğu gibi)
// - "on" + bütün türler açık (okuma cevabı sahte: her ayrıntı satırı görünsün)
// - "off" (izin sorulmamış)

import { test } from "../../fixtures.ts";
import { fakeNotificationRow } from "./fakes.ts";
import { VIEWPORTS, bottomClearance, fakeReadRpc, measure, openAudit, saveData, settingsLayout, settle, shieldSummary, shot, type Theme } from "./kit.ts";

test.use({ actionTimeout: 15_000, navigationTimeout: 45_000 });

const FULL: [string, Theme][] = [
  ["393", "acik"],
  ["360", "acik"],
  ["412", "acik"],
  ["768", "acik"],
  ["1280", "acik"],
  ["393", "koyu"],
  ["1280", "koyu"],
];

for (const [vpId, theme] of FULL) {
  test(`bildirim tüm türler açık (sahte okuma) ${vpId} ${theme}`, async ({ browser }) => {
    test.setTimeout(240_000);
    const vp = VIEWPORTS[vpId];
    const { context, page, shield } = await openAudit(browser, vp, theme, `bildirim-tam-${vpId}-${theme}`, { push: "on" });
    await fakeReadRpc(context, "get_notification_settings", fakeNotificationRow());
    await page.goto("/dashboard/settings", { waitUntil: "domcontentloaded" });
    await settle(page, 2000);
    await page.locator("#settings-notifications-nutrition").waitFor({ timeout: 15_000 });
    await page.locator("#settings-notifications").scrollIntoViewIfNeeded();
    await page.evaluate(() => {
      const top = document.querySelector("#settings-notifications")?.getBoundingClientRect().top ?? 0;
      window.scrollBy(0, top - 90);
    });
    await page.waitForTimeout(500);
    await shot(page, "bildirim-sahte-tam-ilk", vp, theme);
    await shot(page, "bildirim-sahte-tam-tam", vp, theme, { full: true });
    const metrics = await measure(page, { scope: "page" });
    const layout = await settingsLayout(page);
    const bottom = await bottomClearance(page);
    saveData(`20-bildirim-tam-${vpId}-${theme}.json`, { metrics, layout, bottom, shield: shieldSummary(shield) });
    await context.close();
  });
}

test("bildirim açık (gerçek tercihler) 393 açık", async ({ browser }) => {
  test.setTimeout(180_000);
  const vp = VIEWPORTS["393"];
  const { context, page, shield } = await openAudit(browser, vp, "acik", "bildirim-gercek-393", { push: "on" });
  await page.goto("/dashboard/settings", { waitUntil: "domcontentloaded" });
  await settle(page, 2500);
  await shot(page, "bildirim-gercek-tam", vp, "acik", { full: true });
  const metrics = await measure(page, { scope: "page" });
  const layout = await settingsLayout(page);
  saveData("20-bildirim-gercek-393.json", { metrics, layout, shield: shieldSummary(shield) });
  await context.close();
});

test("bildirim kapalı (izin sorulmamış) 393 açık", async ({ browser }) => {
  test.setTimeout(180_000);
  const vp = VIEWPORTS["393"];
  const { context, page, shield } = await openAudit(browser, vp, "acik", "bildirim-kapali-393", { push: "off" });
  await page.goto("/dashboard/settings", { waitUntil: "domcontentloaded" });
  await settle(page, 2000);
  await shot(page, "bildirim-kapali-tam", vp, "acik", { full: true });
  const metrics = await measure(page, { scope: "page" });
  const bottom = await bottomClearance(page);
  saveData("20-bildirim-kapali-393.json", { metrics, bottom, shield: shieldSummary(shield) });
  await context.close();
});
