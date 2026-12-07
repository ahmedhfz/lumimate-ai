// Test hesabı: Beslenme'deki kilo geçmişi paneli. `npm run test:live:test-account -- weight-history.spec.ts`.
//
// 1. Görüntüler (yazmasız): kilo kartı, panel (aralık seçenekleri varsa her biri), grafikte seçili kayıt, kayıt
//    düzenleyicisi ve hafta görünümünün kartı; 393 px açık + koyu ve 1280 px. `.claude/arastirma/kilo-grafigi/` altına
//    (repoya girmez). `WH_STATE` görüntü adlarının önekidir. Az kayıtlı durumlar için `WH_FAKE="2026-12-05:69.8,…"`
//    geçmiş okumasını tarayıcıda sahte cevapla değiştirir (yazma yok; kart gerçek veriyle kalır). `WH_PARTS` çekilecek
//    parçalar (varsayılan hepsi: sheet,scrub,edit,week,desktop).
// 2. GERÇEK yazma: test için boş bir geçmiş güne geçici kilo kaydı açılır (test hesabı istemcisiyle), panelden düzeltilir,
//    silinir ve toast'taki "Geri al"la geri getirilir. Sonunda kayıt istemciyle silinir (hesapta artık bırakılmaz).

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { BrowserContext, Locator, Page, Response } from "@playwright/test";
import { expect, newTestAccountContext, testAccountTest as test } from "../fixtures.ts";
import { repoRoot } from "../paths.ts";
import { openTestAccountClient } from "./client.ts";

const SHOTS = join(repoRoot(), ".claude", "arastirma", "kilo-grafigi");
mkdirSync(SHOTS, { recursive: true });

const STATE = process.env.WH_STATE ?? "hesap";
const FAKE = process.env.WH_FAKE
  ? process.env.WH_FAKE.split(",").map((pair) => {
      const [day, kg] = pair.split(":");
      return { logged_on: day, weight_kg: Number(kg) };
    })
  : null;
const PARTS = new Set((process.env.WH_PARTS ?? "sheet,scrub,edit,week,desktop").split(","));

const THEMES = [
  { name: "acik", mode: "Aydınlık" },
  { name: "koyu", mode: "Karanlık" },
] as const;

const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];

async function applyTheme(context: BrowserContext, mode: string) {
  await context.addInitScript((value: string) => {
    try {
      const raw = window.localStorage.getItem("lumimate:settings");
      const stored = raw ? JSON.parse(raw) : {};
      stored.appearanceMode = value;
      window.localStorage.setItem("lumimate:settings", JSON.stringify(stored));
    } catch {
      // yok say
    }
  }, mode);
}

/** Paneldeki bütün geçmiş okuması (yeniden eskiye, sayfalı) sahte cevapla; hafta görünümünün dar okuması etkilenmez. */
async function fakeHistory(page: Page) {
  if (!FAKE) return;
  await page.route(/\/rest\/v1\/weight_logs\?.*order=logged_on\.desc/, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "content-range": `0-${FAKE.length - 1}/${FAKE.length}` },
      body: JSON.stringify([...FAKE].sort((left, right) => (left.logged_on < right.logged_on ? 1 : -1))),
    }),
  );
}

async function openNutrition(page: Page, path = "/dashboard/nutrition") {
  await page.goto(path, { waitUntil: "domcontentloaded" });
  expect(new URL(page.url()).pathname, "Giriş ekranına düştü: test oturumu geçersiz").toBe(path.split("?")[0]);
  await page.getByRole("button", { name: "Kilo geçmişini aç" }).first().waitFor({ state: "visible", timeout: 60_000 });
  await page.waitForTimeout(800);
}

/** Kartın içeriğine (grafik dahil) dokununca kilo geçmişi açılır: düğmelere değil, verilen noktaya dokunulur. */
async function tapOpensHistory(page: Page, target: Locator) {
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (!box) throw new Error("Dokunulacak alan bulunamadı.");
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  const dialog = page.getByRole("dialog", { name: "Kilo geçmişi" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
}

async function openHistory(page: Page) {
  await page.getByRole("button", { name: "Kilo geçmişini aç" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Kilo geçmişi" });
  await dialog.waitFor({ state: "visible" });
  await dialog.getByRole("slider", { name: "Kilo grafiği" }).waitFor({ state: "visible", timeout: 30_000 });
  // Sıvı yükselişi ve noktaların belirmesi.
  await page.waitForTimeout(1_600);
  return dialog;
}

const shot = (page: Page, name: string) =>
  page.screenshot({ path: join(SHOTS, `${STATE}__${name}.png`), scale: "css", animations: "disabled" });

async function shotOf(locator: Locator, name: string) {
  await locator.scrollIntoViewIfNeeded();
  await locator.screenshot({ path: join(SHOTS, `${STATE}__${name}.png`), scale: "css", animations: "disabled" });
}

test("kilo geçmişi görüntüleri (393 px açık + koyu, 1280 px)", async ({ browser, testAccount }) => {
  test.setTimeout(600_000);
  for (const { name, mode } of THEMES) {
    const { context, shield } = await newTestAccountContext(browser, testAccount, {
      viewport: { width: 393, height: 852 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2,
      locale: "tr-TR",
      timezoneId: "Europe/Istanbul",
      label: `kilo geçmişi 393 ${name}`,
    });
    await applyTheme(context, mode);
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(30_000);
      await fakeHistory(page);
      await openNutrition(page);
      const card = page.locator('section[aria-labelledby="nutrition-weight-title"]');
      await shotOf(card, `kart__393__${name}`);
      // Kartın gövdesine (varsa 7 günlük çizgi, yoksa sayı) dokunmak geçmişi açar.
      const miniChart = card.getByRole("img");
      await tapOpensHistory(page, (await miniChart.count()) ? miniChart : card.locator("p").first());
      await page.evaluate(() => window.scrollTo(0, 0));

      if (PARTS.has("sheet")) {
        const dialog = await openHistory(page);
        await shot(page, `panel__393__${name}`);
        for (const range of ["1 ay", "3 ay"]) {
          const option = dialog.getByRole("button", { name: range, exact: true });
          if (!(await option.isVisible().catch(() => false))) continue;
          await option.click();
          await page.waitForTimeout(700);
          await shot(page, `panel-${range.replace(" ", "")}__393__${name}`);
        }
        const all = dialog.getByRole("button", { name: "Tümü", exact: true });
        if (await all.isVisible().catch(() => false)) await all.click();

        if (PARTS.has("scrub")) {
          const box = await dialog.getByRole("slider", { name: "Kilo grafiği" }).boundingBox();
          if (box) await page.touchscreen.tap(box.x + box.width * 0.3, box.y + box.height / 2);
          await page.waitForTimeout(400);
          await shot(page, `panel-secili__393__${name}`);
          // Aralığın ilk kaydı (klavyeyle Home): fark yerine "İlk kayıt".
          await dialog.getByRole("slider", { name: "Kilo grafiği" }).focus();
          await page.keyboard.press("Home");
          await page.waitForTimeout(300);
          await expect(dialog.getByText(/^(İlk kayıt|Son [13] ayın ilk kaydı)$/)).toBeVisible();
          await shot(page, `panel-ilk__393__${name}`);
        }
        if (PARTS.has("edit")) {
          const row = dialog.getByRole("button", { name: /, düzenle$/ }).first();
          await row.scrollIntoViewIfNeeded();
          await row.click();
          await dialog.getByRole("button", { name: "Kaydet" }).scrollIntoViewIfNeeded();
          await page.waitForTimeout(400);
          await shot(page, `panel-duzenle__393__${name}`);
        }
        await page.keyboard.press("Escape");
        await page.waitForTimeout(500);
      }

      if (PARTS.has("week")) {
        await openNutrition(page, "/dashboard/nutrition?view=week");
        const weekCard = page.locator('section[aria-labelledby="nutrition-week-weight-title"]');
        await shotOf(weekCard, `hafta-kart__393__${name}`);
        // Hafta kartının teknesine (12 haftalık grafik) dokunmak da geçmişi açar.
        const tank = weekCard.locator('[class*="wtTank"]');
        if (await tank.count()) await tapOpensHistory(page, tank);
      }
      await page.close();
      expect(shield.violations).toEqual([]);
      // Yalnız gezinme: sayfaların kendi açılış yazmaları (ensure_recurring_tasks) dışında yazma yok.
      const passed = [...new Set(shield.passed.map((entry) => entry.rpc ?? entry.table ?? entry.path))];
      expect(passed.filter((entry) => entry !== "ensure_recurring_tasks")).toEqual([]);
    } finally {
      await context.close();
    }
  }

  if (!PARTS.has("desktop")) return;
  for (const { name, mode } of THEMES) {
    const { context } = await newTestAccountContext(browser, testAccount, {
      viewport: { width: 1280, height: 860 },
      locale: "tr-TR",
      timezoneId: "Europe/Istanbul",
      label: `kilo geçmişi 1280 ${name}`,
    });
    await applyTheme(context, mode);
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(30_000);
      await fakeHistory(page);
      await openNutrition(page);
      await openHistory(page);
      await shot(page, `panel__1280__${name}`);
      await page.close();
    } finally {
      await context.close();
    }
  }
});

/** Açık toast (panel açıkken de: toast panelin dışında, body'de). */
const toastWith = (page: Page, text: RegExp) => page.locator(".lm-toast[data-state='open']").filter({ hasText: text });

const rpcDone = (name: string) => (response: Response) =>
  new URL(response.url()).pathname.endsWith(`/rest/v1/rpc/${name}`) && response.request().method() === "POST";

function istanbulToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

function shiftDay(key: string, amount: number) {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + amount)).toISOString().slice(0, 10);
}

test("kilo geçmişi: kaydı düzelt, sil ve geri al (gerçek yazma)", async ({ browser, testAccount }) => {
  test.setTimeout(240_000);
  const { client } = await openTestAccountClient({ minRemainingMs: 10 * 60_000 });
  const today = istanbulToday();
  // Boş bir geçmiş gün (3 ay aralığının içinde): kayıtlı günlere dokunulmaz.
  const { data: rows, error: readError } = await client.from("weight_logs").select("logged_on").gte("logged_on", shiftDay(today, -80));
  if (readError) throw new Error(readError.message);
  const taken = new Set((rows ?? []).map((row) => row.logged_on));
  const day = Array.from({ length: 40 }, (_, index) => shiftDay(today, -40 - index)).find((candidate) => !taken.has(candidate));
  if (!day) throw new Error("Geçici kayıt için boş gün bulunamadı.");
  const [, monthNumber, dayNumber] = day.split("-").map(Number);
  const rowName = new RegExp(`^${dayNumber} ${MONTHS[monthNumber - 1]} `);

  const created = await client.rpc("upsert_weight_log", { p_logged_on: day, p_weight_kg: 61.3 });
  if (created.error) throw new Error(created.error.message);

  const { context, shield } = await newTestAccountContext(browser, testAccount, {
    viewport: { width: 393, height: 852 },
    isMobile: true,
    hasTouch: true,
    locale: "tr-TR",
    timezoneId: "Europe/Istanbul",
    label: "kilo geçmişi yazma",
  });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(30_000);
    await openNutrition(page);
    const dialog = await openHistory(page);
    const row = dialog.getByRole("button", { name: rowName });
    await row.scrollIntoViewIfNeeded();
    await expect(row).toContainText("61,3");

    // Düzelt: +0,2 kg.
    await row.click();
    await dialog.getByRole("button", { name: "0,1 kg artır" }).click();
    await dialog.getByRole("button", { name: "0,1 kg artır" }).click();
    const saved = page.waitForResponse(rpcDone("upsert_weight_log"));
    await dialog.getByRole("button", { name: "Kaydet" }).click();
    expect((await saved).status()).toBeLessThan(400);
    await expect(toastWith(page, /kilosu güncellendi: 61,5 kg/)).toBeVisible();
    await expect(row).toContainText("61,5");

    // Sil, sonra "Geri al".
    await row.click();
    const deleted = page.waitForResponse(rpcDone("delete_weight_log"));
    await dialog.getByRole("button", { name: "Sil", exact: true }).click();
    expect((await deleted).status()).toBeLessThan(400);
    const deleteToast = toastWith(page, /kilosu silindi/);
    await expect(deleteToast).toBeVisible();
    await expect(row).toHaveCount(0);
    const restored = page.waitForResponse(rpcDone("upsert_weight_log"));
    await deleteToast.getByRole("button", { name: "Geri al" }).click();
    expect((await restored).status()).toBeLessThan(400);
    await expect(row).toContainText("61,5");

    const { data: after } = await client.from("weight_logs").select("weight_kg").eq("logged_on", day);
    expect((after ?? []).map((entry) => Number(entry.weight_kg))).toEqual([61.5]);
    expect(shield.violations).toEqual([]);
    await page.close();
  } finally {
    await context.close();
    const { error } = await client.rpc("delete_weight_log", { p_logged_on: day });
    if (error && error.code !== "P0002") throw new Error(`Geçici kilo kaydı silinemedi (${day}): ${error.message}`);
  }
});
