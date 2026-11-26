// Test hesabı: yazılım klavyesi açıkken düzen, masaüstü Playwright'ta BENZETİMLE. Android Chrome'da viewport
// `interactive-widget=resizes-content`tir: klavye açılınca düzen viewport'u küçülür. Burada aynı şey yazı alanına
// odaklanıp pencereyi 393×750'den 393×472'ye (emülatörde ölçülen klavye: 278 px) indirerek yapılır; kabuğun
// `html[data-keyboard-open]` bayrağı (use-keyboard-open.ts) gerçek telefondaki gibi bu küçülmeden kurulur.
// Gerçek klavye ve Chrome'un kendi davranışı için emülatör: `npm run device:keyboard` (tests/device/keyboard.ts).
//
//   LIVE_BASE_URL=http://localhost:3017 npm run test:live:test-account -- keyboard-layout.spec.ts
//
// Yazmasız: hiçbir form gönderilmez, Asistan'a mesaj gitmez; yazılan metin kapatmadan önce silinir. Görüntüler
// `.claude/arastirma/klavye-duzeltme/playwright/` altına (repoya girmez).

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { expect, newTestAccountContext, testAccountTest as test } from "../fixtures.ts";
import { repoRoot } from "../paths.ts";

const SHOTS = join(repoRoot(), ".claude", "arastirma", "klavye-duzeltme", "playwright");
mkdirSync(SHOTS, { recursive: true });

const PHONE = { width: 393, height: 750 };
const PHONE_KEYBOARD = { width: 393, height: 472 };
const DESKTOP = { width: 1280, height: 800 };

async function openScreen(page: Page, path: string) {
  await page.goto(path, { waitUntil: "domcontentloaded" });
  expect(new URL(page.url()).pathname, "Giriş ekranına düştü: test oturumu geçersiz").toBe(path);
  await page.locator("main").first().waitFor({ state: "visible", timeout: 30_000 });
  await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" }).catch(() => undefined);
  await page.waitForTimeout(800);
}

async function rect(locator: Locator) {
  const box = await locator.first().boundingBox();
  expect(box, "öğe ölçülemedi").not.toBeNull();
  return box as { x: number; y: number; width: number; height: number };
}

const keyboardFlag = (page: Page) => page.evaluate(() => document.documentElement.hasAttribute("data-keyboard-open"));

/** Kurulu PWA (standalone, adres çubuğu yok): pencere daha uzun, klavyeyle 500 px'in üstünde kalır (kısa pencere değil). */
const PWA = { width: 393, height: 806 };
const PWA_KEYBOARD = { width: 393, height: 528 };

/** Klavye benzetimi: alana odaklan, pencereyi klavye kadar kısalt; bayrak kurulana kadar bekle. */
async function openKeyboard(page: Page, field: Locator, size = PHONE_KEYBOARD) {
  await field.first().focus();
  await page.setViewportSize(size);
  await expect.poll(() => keyboardFlag(page)).toBe(true);
  await page.waitForTimeout(400);
}

async function closeKeyboard(page: Page, size = PHONE) {
  await page.setViewportSize(size);
  await expect.poll(() => keyboardFlag(page)).toBe(false);
}

test("klavye açıkken telefonda Asistan, öğün ve görev panelleri (benzetim) + masaüstü", async ({ browser, testAccount }) => {
  test.setTimeout(300_000);
  // isMobile kullanılmaz: Chromium'un mobil benzetimi pencere boyu değişince belgenin kaydırma yüksekliğini eski boyda
  // bırakıyor (gerçek telefonda yok). Dokunmatik (`hasTouch`) `pointer: coarse` verir; klavye bayrağı için yeter.
  const { context, shield } = await newTestAccountContext(browser, testAccount, {
    viewport: PHONE,
    hasTouch: true,
    deviceScaleFactor: 3,
    locale: "tr-TR",
    timezoneId: "Europe/Istanbul",
    reducedMotion: "reduce",
    label: "klavye düzeni 393",
  });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(25_000);
    const nav = page.locator('nav[aria-label="Ana menü"]');

    // Asistan: başlık görünür, alt menü gizli, yazma alanı klavyenin hemen üstünde, mesajlar arada.
    await openScreen(page, "/dashboard/companion");
    const form = page.locator('form[aria-label="Lumi\'ye mesaj"]');
    await page.screenshot({ path: join(SHOTS, "asistan__393.png"), animations: "disabled" });
    await openKeyboard(page, form.locator("textarea"));
    await form.locator("textarea").fill("Yarin icin kisa bir plan");
    await expect(nav).toBeHidden();
    // Kısa sohbet klavyeyle kısalan pencereye sığar: sayfanın süs katmanı belgeyi uzatıp boş zemine kaydırtmaz.
    const extent = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
    expect(extent, "kısa sohbette boş kaydırma payı").toBeLessThanOrEqual(120);
    const composer = await rect(form);
    const history = await rect(page.getByRole("button", { name: "Sohbet geçmişini aç" }).filter({ visible: true }));
    expect(history.y, "geçmiş düğmesi görünür alanda").toBeGreaterThanOrEqual(0);
    const gap = PHONE_KEYBOARD.height - (composer.y + composer.height);
    expect(gap, "yazma alanı klavyenin hemen üstünde").toBeGreaterThanOrEqual(4);
    expect(gap).toBeLessThanOrEqual(16);
    expect(composer.y - (history.y + history.height), "mesajlara yer kalıyor").toBeGreaterThan(200);
    await page.screenshot({ path: join(SHOTS, "asistan__393__klavye.png"), animations: "disabled" });
    await form.locator("textarea").fill("");
    await closeKeyboard(page);
    await expect(nav).toBeVisible();

    // Aynısı kurulu PWA yüksekliğinde (klavyeyle 528 px: kısa pencere kuralları devreye girmez, başlık yine yapışık).
    await page.setViewportSize(PWA);
    await openScreen(page, "/dashboard/companion");
    await openKeyboard(page, form.locator("textarea"), PWA_KEYBOARD);
    await expect(nav).toBeHidden();
    const pwaComposer = await rect(form);
    const pwaHistory = await rect(page.getByRole("button", { name: "Sohbet geçmişini aç" }).filter({ visible: true }));
    expect(pwaHistory.y).toBeGreaterThanOrEqual(0);
    const pwaGap = PWA_KEYBOARD.height - (pwaComposer.y + pwaComposer.height);
    expect(pwaGap).toBeGreaterThanOrEqual(4);
    expect(pwaGap).toBeLessThanOrEqual(16);
    await page.screenshot({ path: join(SHOTS, "asistan__393-pwa__klavye.png"), animations: "disabled" });
    await closeKeyboard(page, PWA);
    await expect(nav).toBeVisible();
    await page.setViewportSize(PHONE);

    // Öğün "Yaz" paneli: panel klavyenin üstüne sığar, X ve öğün seçici görünür, gövde kayar.
    await openScreen(page, "/dashboard/nutrition");
    await page.getByRole("button", { name: "Yazarak ekle" }).first().click();
    const meal = page.getByRole("dialog", { name: "Öğün ekle" });
    await meal.waitFor({ state: "visible" });
    await page.waitForTimeout(800);
    await page.screenshot({ path: join(SHOTS, "ogun-yaz__393.png"), animations: "disabled" });
    const mealField = meal.getByPlaceholder(/^Ne yedin/);
    await openKeyboard(page, mealField);
    await mealField.fill("yogurt");
    await page.waitForTimeout(1200);
    const mealBox = await rect(meal);
    const mealClose = await rect(meal.getByRole("button", { name: "Kapat" }));
    const slots = await rect(meal.getByRole("group", { name: "Öğün" }));
    expect(mealBox.y, "panelin üstü görünür alanda").toBeGreaterThanOrEqual(0);
    expect(mealBox.y + mealBox.height, "panelin altı klavyenin üstünde").toBeLessThanOrEqual(PHONE_KEYBOARD.height);
    expect(mealClose.y, "X görünür").toBeGreaterThanOrEqual(0);
    expect(slots.y + slots.height, "öğün seçici görünür").toBeLessThanOrEqual(PHONE_KEYBOARD.height);
    await page.screenshot({ path: join(SHOTS, "ogun-yaz__393__klavye.png"), animations: "disabled" });
    await mealField.fill("");
    await closeKeyboard(page);
    await meal.getByRole("button", { name: "Kapat" }).click();
    await meal.waitFor({ state: "hidden" });

    // Görev ekleme paneli: eskisi gibi klavyenin üstünde, "Ekle" ve X görünür.
    await openScreen(page, "/dashboard/today");
    await page.getByRole("button", { name: "Görev ekle", exact: true }).filter({ visible: true }).first().click();
    const task = page.getByRole("dialog").filter({ visible: true }).last();
    await task.waitFor({ state: "visible" });
    await page.waitForTimeout(800);
    await page.screenshot({ path: join(SHOTS, "gorev-ekle__393.png"), animations: "disabled" });
    const taskField = task.getByPlaceholder("Örn. Yarın 9'da dişçi");
    await openKeyboard(page, taskField);
    await taskField.fill("Klavye denemesi");
    const add = await rect(task.getByRole("button", { name: "Ekle", exact: true }));
    const taskClose = await rect(task.getByRole("button", { name: "Kapat" }));
    expect(taskClose.y).toBeGreaterThanOrEqual(0);
    expect(add.y + add.height, "Ekle klavyenin üstünde").toBeLessThanOrEqual(PHONE_KEYBOARD.height);
    await page.screenshot({ path: join(SHOTS, "gorev-ekle__393__klavye.png"), animations: "disabled" });
    await taskField.fill("");
    await closeKeyboard(page);
    await task.getByRole("button", { name: "Kapat" }).click();
    await task.waitFor({ state: "hidden" });
    await page.close();
    expect(shield.violations).toEqual([]);
  } finally {
    await context.close();
  }

  // Masaüstü: bayrak hiç kurulmaz (fare işaretçisi); Asistan, öğün paneli ve görev paneli eskisi gibi.
  const desktop = await newTestAccountContext(browser, testAccount, {
    viewport: DESKTOP,
    locale: "tr-TR",
    timezoneId: "Europe/Istanbul",
    reducedMotion: "reduce",
    label: "klavye düzeni masaüstü",
  });
  try {
    const page = await desktop.context.newPage();
    page.setDefaultTimeout(25_000);
    await openScreen(page, "/dashboard/companion");
    await page.locator('form[aria-label="Lumi\'ye mesaj"]').filter({ visible: true }).locator("textarea").focus();
    await page.setViewportSize({ width: DESKTOP.width, height: 560 });
    await page.waitForTimeout(500);
    expect(await keyboardFlag(page), "masaüstünde pencere kısalınca bayrak kurulmaz").toBe(false);
    await page.setViewportSize(DESKTOP);
    await page.screenshot({ path: join(SHOTS, "asistan__1280.png"), animations: "disabled" });

    await openScreen(page, "/dashboard/nutrition");
    await page.getByRole("button", { name: "Yazarak ekle" }).first().click();
    await page.getByRole("dialog", { name: "Öğün ekle" }).waitFor({ state: "visible" });
    await page.waitForTimeout(800);
    await page.screenshot({ path: join(SHOTS, "ogun-yaz__1280.png"), animations: "disabled" });
    await page.keyboard.press("Escape");

    await openScreen(page, "/dashboard/today");
    await page.getByRole("button", { name: "Görev ekle", exact: true }).filter({ visible: true }).first().click();
    await page.getByRole("dialog").filter({ visible: true }).last().waitFor({ state: "visible" });
    await page.waitForTimeout(800);
    await page.screenshot({ path: join(SHOTS, "gorev-ekle__1280.png"), animations: "disabled" });
    await page.keyboard.press("Escape");
    await page.close();
    expect(desktop.shield.violations).toEqual([]);
  } finally {
    await desktop.context.close();
  }
});
