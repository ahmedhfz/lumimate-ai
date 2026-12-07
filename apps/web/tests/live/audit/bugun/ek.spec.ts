// Ana taramadan sonra hedefli ek kontroller: gerçek piksellerden kontrast, "Sonra"da uzun başlık, başarılı silme
// toast'ı (yalnız sahte RPC sonucu değişir, kalkan gevşemez) ve Gün Akışı yüklenirken alt menü etiketi.

import type { Page } from "@playwright/test";
import { test } from "../../fixtures.ts";
import { AFTERNOON, CALENDAR_ACTIVE, EVENING, FULL_DAY } from "./data.ts";
import { closeSheet, contrastScan, measure, openScenario, saveJson, settle, shot, shotName, type Theme, type Width } from "./lib.ts";

test.describe.configure({ mode: "parallel" });

async function scanAt(page: Page, label: string, store: Record<string, unknown>, scope?: string) {
  const rows = await contrastScan(page, scope);
  store[label] = rows
    .filter((row) => row.contrast < (row.fontSize >= 24 || (row.fontSize >= 18.5 && Number(row.weight) >= 700) ? 3 : 4.5))
    .map((row) => `${row.contrast} | ${row.fontSize}px/${row.weight} | ${row.color} on ${row.bg} | ${row.text}`);
  store[`${label}#hepsi`] = rows.length;
}

const CONTRAST_CELLS: Array<{ width: Width; theme: Theme }> = [
  { width: "393", theme: "acik" },
  { width: "393", theme: "koyu" },
  { width: "1280", theme: "acik" },
  { width: "1280", theme: "koyu" },
];

for (const { width, theme } of CONTRAST_CELLS) {
  test(`ek kontrast ${width} ${theme}`, async ({ browser }) => {
    test.setTimeout(10 * 60_000);
    const store: Record<string, unknown> = {};
    {
      const s = await openScenario(browser, width, theme, "ek-kontrast", { clock: AFTERNOON, tasks: FULL_DAY, calendar: CALENDAR_ACTIVE });
      const { page } = s;
      await page.goto("/dashboard/today", { waitUntil: "domcontentloaded" });
      await settle(page, 2500);
      await scanAt(page, "bugun-ust", store);
      await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" as ScrollBehavior }));
      await page.waitForTimeout(500);
      await scanAt(page, "bugun-son", store);
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior }));
      await page.waitForTimeout(300);
      for (const [name, locator] of [
        ["kacirilanlar", page.getByRole("button", { name: /^Kaçırılanlar:/ })],
        ["dunden-kalanlar", page.getByRole("button", { name: /kalanlar:/ })],
        ["gorev-detayi", page.locator('[aria-label="Sıradaki görev"] button[aria-label$="Ayrıntıları aç"]')],
      ] as const) {
        try {
          const target = locator.filter({ visible: true }).first();
          await target.scrollIntoViewIfNeeded();
          await target.click();
          await page.locator('[role="dialog"]:visible').last().waitFor();
          await page.waitForTimeout(2500);
          await scanAt(page, `panel-${name}`, store, '[role="dialog"]');
          await closeSheet(page);
        } catch (error) {
          store[`panel-${name}`] = `HATA ${(error as Error).message.split("\n")[0]}`;
        }
      }
      await s.close();
    }
    {
      const s = await openScenario(browser, width, theme, "ek-kontrast-aksam", { clock: EVENING, tasks: FULL_DAY });
      const { page } = s;
      await page.goto("/dashboard/today", { waitUntil: "domcontentloaded" });
      await settle(page, 2500);
      try {
        await page.getByRole("button", { name: /^Günü kapat:/ }).filter({ visible: true }).first().click();
        await page.locator('[role="dialog"]:visible').last().waitFor();
        await page.waitForTimeout(2500);
        await scanAt(page, "panel-gunu-kapat", store, '[role="dialog"]');
      } catch (error) {
        store["panel-gunu-kapat"] = `HATA ${(error as Error).message.split("\n")[0]}`;
      }
      await s.close();
    }
    {
      const s = await openScenario(browser, width, theme, "ek-kontrast-ga", { clock: AFTERNOON, tasks: FULL_DAY });
      const { page } = s;
      await page.goto("/dashboard/day-flow", { waitUntil: "domcontentloaded" });
      await settle(page, 2500);
      await scanAt(page, "gunakisi-ust", store);
      await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" as ScrollBehavior }));
      await page.waitForTimeout(500);
      await scanAt(page, "gunakisi-son", store);
      await s.close();
    }
    saveJson(`kontrast__${width}__${theme}`, store);
  });
}

const LONG_UPNEXT = FULL_DAY.map((row) =>
  row.title === "Market alışverişi" ? { ...row, title: "Market alışverişi: süt, yumurta, deterjan, kedi maması ve meyve" } : row,
);

for (const width of ["360", "393"] as const) {
  test(`ek sonra-uzun ${width}`, async ({ browser }) => {
    const s = await openScenario(browser, width, "acik", "ek-sonra-uzun", { clock: AFTERNOON, tasks: LONG_UPNEXT });
    const { page } = s;
    await page.goto("/dashboard/today", { waitUntil: "domcontentloaded" });
    await settle(page, 2500);
    const section = page.locator('[aria-label="Sonraki görevler"]').first();
    await section.scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy({ top: 120, behavior: "instant" as ScrollBehavior }));
    await page.waitForTimeout(400);
    await shot(page, "sonra-uzun", width, "acik");
    saveJson(shotName("sonra-uzun", width, "acik"), { metrics: await measure(page, '[aria-label="Sonraki görevler"]') });
    await s.close();
  });
}

for (const { width, theme } of [
  { width: "393" as const, theme: "acik" as const },
  { width: "393" as const, theme: "koyu" as const },
  { width: "1280" as const, theme: "acik" as const },
]) {
  test(`ek silindi-toast ${width} ${theme}`, async ({ browser }) => {
    const s = await openScenario(browser, width, theme, "ek-silindi", {
      clock: AFTERNOON,
      tasks: FULL_DAY,
      // Silme yine kalkanda yutulur; yalnız sahte cevabı "başarılı" görünür (istemci arşiv kimliği bekler).
      rpcResults: { archive_task_with_progress: "00000000-0000-4000-8000-000000000005" },
    });
    const { page } = s;
    await page.goto("/dashboard/today", { waitUntil: "domcontentloaded" });
    await settle(page, 2500);
    await page.locator('[aria-label="Sıradaki görev"] button[aria-label$="Ayrıntıları aç"]').filter({ visible: true }).first().click();
    await page.locator('[role="dialog"]:visible').last().waitFor();
    await page.waitForTimeout(700);
    await page.locator('[role="dialog"] button').filter({ hasText: /^Sil$/ }).filter({ visible: true }).first().click();
    await page.waitForTimeout(1300);
    await shot(page, "toast-silindi-basarili", width, theme);
    const toast = await page.evaluate(() => {
      const el = Array.from(document.querySelectorAll("[role=status], [role=alert], [aria-live]")).find((node) =>
        /silindi/.test((node as HTMLElement).innerText || ""),
      );
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { text: (el as HTMLElement).innerText, rect: { x: r.left, y: r.top, w: r.width, h: r.height } };
    });
    saveJson(shotName("toast-silindi-basarili", width, theme), { toast, blocked: s.shield.blocked.map((b) => `${b.category} ${b.rpc ?? b.table ?? b.url}`) });
    await s.close();
  });
}

test("ek gunakisi alt menü etiketi", async ({ browser }) => {
  const result: Record<string, unknown> = {};
  for (const mode of ["hang", "loaded"] as const) {
    const s = await openScenario(browser, "393", "acik", `ek-nav-${mode}`, mode === "hang" ? { tasks: "hang" } : { clock: AFTERNOON, tasks: FULL_DAY });
    const { page } = s;
    await page.goto("/dashboard/day-flow", { waitUntil: "domcontentloaded" });
    for (const ms of [1500, 4000, 9000]) {
      await page.waitForTimeout(ms === 1500 ? 1500 : ms === 4000 ? 2500 : 5000);
      result[`${mode}-${ms}`] = await page.evaluate(() => {
        const nav = document.querySelector('nav[aria-label="Ana menü"]');
        const active = nav?.querySelector('[aria-current="page"]') as HTMLElement | null;
        return { activeText: active?.innerText ?? null, activeLabel: active?.getAttribute("aria-label") ?? null, navText: (nav as HTMLElement | null)?.innerText ?? null };
      });
      await shot(page, `nav-${mode}-${ms}`, "393", "acik");
    }
    await s.close();
  }
  saveJson("ek-nav", result);
});
