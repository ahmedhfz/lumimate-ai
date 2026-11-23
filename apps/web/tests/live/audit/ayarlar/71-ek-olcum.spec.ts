// Ek ölçümler (yalnız okuma): 1280'de AI tonu diyaloğunun iki sütunlu seçenekleri, hava durumu panelinde kaynak
// bağlantılarının etkin vuruş alanları ve profil satırının iskelet/yüklenmiş yüksekliği (profiles okuması geciktirilir).

import { test } from "../../fixtures.ts";
import { OPEN_SHEET, VIEWPORTS, openAudit, saveData, settle, waitAiReady, waitSheet } from "./kit.ts";

test.use({ actionTimeout: 15_000, navigationTimeout: 45_000 });

test("ek ölçüm: 1280 tercih diyaloğu sütunları", async ({ browser }) => {
  test.setTimeout(180_000);
  const { context, page } = await openAudit(browser, VIEWPORTS["1280"], "acik", "ek-1280");
  await page.goto("/dashboard/settings?tab=ai-memory", { waitUntil: "domcontentloaded" });
  await settle(page, 1200);
  await waitAiReady(page);
  await page.getByRole("button", { name: /^AI tonu:/ }).click();
  await waitSheet(page);
  const options = await page.evaluate((selector) => {
    const sheet = document.querySelector(selector);
    return Array.from(sheet?.querySelectorAll<HTMLElement>('[role="group"] > button') ?? []).map((button) => {
      const r = button.getBoundingClientRect();
      const text = button.querySelector<HTMLElement>("span.min-w-0");
      const desc = text?.children[1] as HTMLElement | undefined;
      const dr = desc?.getBoundingClientRect();
      const cs = desc ? getComputedStyle(desc) : null;
      return {
        label: (text?.children[0] as HTMLElement | undefined)?.innerText,
        card: { w: Math.round(r.width), h: Math.round(r.height) },
        textColumn: text ? Math.round(text.getBoundingClientRect().width) : null,
        desc: dr && cs ? { fontSize: cs.fontSize, lineHeight: cs.lineHeight, lines: Math.round(dr.height / parseFloat(cs.lineHeight)) } : null,
      };
    });
  }, OPEN_SHEET);
  saveData("71-ek-1280-tercih.json", { options });
  await context.close();
});

test("ek ölçüm: 393 kaynak bağlantıları ve profil iskeleti", async ({ browser }) => {
  test.setTimeout(180_000);
  const vp = VIEWPORTS["393"];
  const { context, page } = await openAudit(browser, vp, "acik", "ek-393");
  // profiles okuması 6 sn gecikir: iskelet satırının yüksekliği ölçülür, sonra yüklenmiş hali.
  await context.route("**/rest/v1/profiles*", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    await new Promise((resolve) => setTimeout(resolve, 6000));
    return route.fallback();
  });
  await page.goto("/dashboard/settings", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2500);
  const profileRow = () =>
    page.evaluate(() => {
      const button = document.querySelector<HTMLElement>("main button[aria-busy], main button[aria-label$='profili düzenle']");
      const caption = document.getElementById("settings-experience")?.getBoundingClientRect();
      return { busy: button?.getAttribute("aria-busy") ?? null, h: button?.getBoundingClientRect().height ?? null, deneyimTop: caption?.top ?? null };
    });
  const skeleton = await profileRow();
  await page.waitForTimeout(6000);
  await settle(page, 800);
  const loaded = await profileRow();

  await page.getByRole("button", { name: "AI", exact: true }).click();
  await settle(page, 1200);
  await waitAiReady(page);
  await page.getByRole("button", { name: /^Hava durumu (için şehir seç|şehrini değiştir)/ }).click();
  await waitSheet(page);
  const links = await page.evaluate((selector) => {
    const sheet = document.querySelector(selector);
    const anchors = Array.from(sheet?.querySelectorAll<HTMLAnchorElement>("a[href]") ?? []);
    return anchors.map((a) => {
      const r = a.getBoundingClientRect();
      const after = getComputedStyle(a, "::after");
      const top = parseFloat(after.top);
      const bottom = parseFloat(after.bottom);
      return {
        text: a.innerText.trim(),
        rect: { x: Math.round(r.left), y: Math.round(r.top * 10) / 10, w: Math.round(r.width), h: Math.round(r.height * 10) / 10 },
        hitArea: { top: Math.round((r.top + (Number.isFinite(top) ? top : 0)) * 10) / 10, bottom: Math.round((r.bottom - (Number.isFinite(bottom) ? bottom : 0)) * 10) / 10 },
      };
    });
  }, OPEN_SHEET);
  saveData("71-ek-393.json", { skeleton, loaded, links });
  await context.close();
});
