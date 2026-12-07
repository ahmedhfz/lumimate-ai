// Bugün (/dashboard/today) ve Gün Akışı (/dashboard/day-flow) görsel denetimi. Her (genişlik, tema) için sayfa ve
// açılan paneller çekilir, tarayıcıda ölçülür. Gerçek hesapta bugün görev olmadığı için dolu/kaçırılan/akşam durumları
// uydurma okuma cevaplarıyla üretilir (data.ts). Yazmalar kalkanda yutulur.

import type { Page } from "@playwright/test";
import { test } from "../../fixtures.ts";
import { AFTERNOON, ALL_DONE, ALL_MISSED, CALENDAR_ACTIVE, EVENING, FULL_DAY } from "./data.ts";
import {
  bottomClearance,
  closeSheet,
  MATRIX,
  measure,
  openScenario,
  pageShots,
  saveJson,
  settle,
  sheetShots,
  shot,
  shotName,
  type Theme,
  type Width,
} from "./lib.ts";

test.describe.configure({ mode: "parallel" });

type Notes = string[];

async function step(notes: Notes, name: string, run: () => Promise<unknown>) {
  try {
    await run();
    notes.push(`ok: ${name}`);
  } catch (error) {
    notes.push(`HATA: ${name}: ${(error as Error).message.split("\n")[0]}`);
  }
}

async function fullPageAudit(page: Page, surface: string, width: Width, theme: Theme) {
  const files = await pageShots(page, surface, width, theme);
  const metrics = await measure(page);
  const clearance = await bottomClearance(page);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior }));
  saveJson(shotName(surface, width, theme), { files, metrics, clearance });
}

async function clickVisible(page: Page, locator: ReturnType<Page["locator"]>) {
  const target = locator.filter({ visible: true }).first();
  await target.scrollIntoViewIfNeeded();
  await target.click();
}

for (const { width, theme } of MATRIX) {
  test(`Bugün ${width} ${theme}`, async ({ browser }) => {
    test.setTimeout(20 * 60_000);
    const notes: Notes = [];
    const blocked: string[] = [];
    const desktop = width === "1280";

    // 1) Dolu gün, öğleden sonra (uydurma görevler + takvim).
    {
      const s = await openScenario(browser, width, theme, "bugun-dolu", { clock: AFTERNOON, tasks: FULL_DAY, calendar: CALENDAR_ACTIVE });
      const { page } = s;
      await page.goto("/dashboard/today", { waitUntil: "domcontentloaded" });
      await settle(page, 2500);
      await step(notes, "bugun-dolu sayfa", () => fullPageAudit(page, "bugun-dolu", width, theme));

      await step(notes, "lumi adası", async () => {
        await clickVisible(page, page.getByRole("button", { name: /öneri/ }));
        await page.waitForTimeout(1000);
        await shot(page, "lumi-ada", width, theme);
        saveJson(shotName("lumi-ada", width, theme), { metrics: await measure(page) });
        await page.keyboard.press("Escape");
        await page.waitForTimeout(600);
      });

      await step(notes, "kaçırılanlar", async () => {
        await clickVisible(page, page.getByRole("button", { name: /^Kaçırılanlar:/ }));
        await sheetShots(page, "kacirilanlar", width, theme);
        await closeSheet(page);
      });

      await step(notes, "dünden kalanlar", async () => {
        await clickVisible(page, page.getByRole("button", { name: /kalanlar:/ }));
        await sheetShots(page, "dunden-kalanlar", width, theme);
        await closeSheet(page);
      });

      await step(notes, "takvim etkinliği", async () => {
        await clickVisible(page, page.locator('section[aria-label="Bugün takvimde"] button').filter({ hasText: "Diş hekimi" }));
        await sheetShots(page, "takvim-etkinligi", width, theme);
        await closeSheet(page);
      });

      await step(notes, "görev ekle", async () => {
        await clickVisible(page, page.getByRole("button", { name: "Görev ekle", exact: true }));
        await sheetShots(page, "gorev-ekle", width, theme);
        await closeSheet(page);
      });

      await step(notes, "görev detayı", async () => {
        await clickVisible(page, page.locator('[aria-label="Sıradaki görev"] button[aria-label$="Ayrıntıları aç"]'));
        await sheetShots(page, "gorev-detayi", width, theme);
      });
      await step(notes, "görev detayı ertele", async () => {
        await clickVisible(page, page.locator('[role="dialog"] button').filter({ hasText: /^Ertele$/ }));
        await page.waitForTimeout(700);
        await shot(page, "gorev-detayi-ertele", width, theme);
      });
      await step(notes, "görev düzenle", async () => {
        await clickVisible(page, page.locator('[role="dialog"] button').filter({ hasText: /^Düzenle$/ }));
        await sheetShots(page, "gorev-duzenle", width, theme);
        await closeSheet(page);
      });
      await step(notes, "görev sil toast", async () => {
        if (await page.locator('[role="dialog"]:visible').count()) await closeSheet(page);
        await clickVisible(page, page.locator('[aria-label="Sıradaki görev"] button[aria-label$="Ayrıntıları aç"]'));
        await page.locator('[role="dialog"]:visible').first().waitFor();
        await page.waitForTimeout(600);
        await clickVisible(page, page.locator('[role="dialog"] button').filter({ hasText: /^Sil$/ }));
        await page.waitForTimeout(1200);
        await shot(page, "toast-silindi", width, theme);
      });
      blocked.push(...s.shield.blocked.map((b) => `dolu: ${b.category} ${b.method} ${b.rpc ?? b.table ?? new URL(b.url).pathname}`));
      await s.close();
    }

    // 2) Akşam: "Günü kapat" girişi ve paneli.
    {
      const s = await openScenario(browser, width, theme, "bugun-aksam", { clock: EVENING, tasks: FULL_DAY, calendar: CALENDAR_ACTIVE });
      const { page } = s;
      await page.goto("/dashboard/today", { waitUntil: "domcontentloaded" });
      await settle(page, 2500);
      await step(notes, "bugun-aksam sayfa", () => fullPageAudit(page, "bugun-aksam", width, theme));
      await step(notes, "günü kapat", async () => {
        await clickVisible(page, page.getByRole("button", { name: /^Günü kapat:/ }));
        await sheetShots(page, "gunu-kapat", width, theme);
        await closeSheet(page);
      });
      blocked.push(...s.shield.blocked.map((b) => `aksam: ${b.category} ${b.method} ${b.rpc ?? b.table ?? new URL(b.url).pathname}`));
      await s.close();
    }

    // 3) Gerçek veri: bugün görev yok (boş durum).
    {
      const s = await openScenario(browser, width, theme, "bugun-bos", { tasks: "real" });
      const { page } = s;
      await page.goto("/dashboard/today", { waitUntil: "domcontentloaded" });
      await settle(page, 2500);
      await step(notes, "bugun-bos sayfa", () => fullPageAudit(page, "bugun-bos", width, theme));
      blocked.push(...s.shield.blocked.map((b) => `bos: ${b.category} ${b.method} ${b.rpc ?? b.table ?? new URL(b.url).pathname}`));
      await s.close();
    }

    // 4) Gerçek veri + ilk küçük adım önerisi (localStorage) + doğum günü (getUser cevabı değişir).
    {
      const s = await openScenario(browser, width, theme, "bugun-kartlar", {
        tasks: "real",
        firstTask: "Masamı 10 dakika topla ve yarın için tek bir öncelik seç",
        birthday: "1996-11-22",
      });
      const { page } = s;
      await page.goto("/dashboard/today", { waitUntil: "domcontentloaded" });
      await settle(page, 2500);
      await step(notes, "bugun-kartlar sayfa", () => fullPageAudit(page, "bugun-kartlar", width, theme));
      await s.close();
    }

    // 5-8) Tek ekranlık durumlar.
    const states: Array<{ name: string; options: Parameters<typeof openScenario>[4]; wait: number }> = [
      { name: "bugun-tamam", options: { clock: AFTERNOON, tasks: ALL_DONE }, wait: 2500 },
      { name: "bugun-kacirilan", options: { clock: AFTERNOON, tasks: ALL_MISSED }, wait: 2500 },
      { name: "bugun-hata", options: { tasks: "error" }, wait: 6000 },
      { name: "bugun-yukleniyor", options: { tasks: "hang" }, wait: 0 },
    ];
    for (const state of states) {
      const s = await openScenario(browser, width, theme, state.name, state.options);
      const { page } = s;
      await page.goto("/dashboard/today", { waitUntil: "domcontentloaded" });
      if (state.wait) await settle(page, state.wait);
      else await page.waitForTimeout(2500);
      await step(notes, `${state.name} ekran`, async () => {
        await shot(page, state.name, width, theme, "ust");
        saveJson(shotName(state.name, width, theme), { metrics: await measure(page) });
      });
      await s.close();
    }

    saveJson(`notlar-bugun__${width}__${theme}`, { notes, blocked, desktop });
  });

  test(`Gün Akışı ${width} ${theme}`, async ({ browser }) => {
    test.setTimeout(20 * 60_000);
    const notes: Notes = [];
    const blocked: string[] = [];
    const desktop = width === "1280";

    {
      const s = await openScenario(browser, width, theme, "gunakisi-dolu", { clock: AFTERNOON, tasks: FULL_DAY });
      const { page } = s;
      await page.goto("/dashboard/day-flow", { waitUntil: "domcontentloaded" });
      await settle(page, 2500);
      await step(notes, "gunakisi-dolu sayfa", () => fullPageAudit(page, "gunakisi-dolu", width, theme));

      await step(notes, "ga görev detayı", async () => {
        await clickVisible(page, page.locator('main button[aria-label^="Sunum taslağını"][aria-label$="Ayrıntıları aç"]'));
        await sheetShots(page, "ga-gorev-detayi", width, theme);
        await closeSheet(page);
      });
      await step(notes, "ga görev ekle", async () => {
        const name = desktop ? "Görev" : "Görev ekle";
        await clickVisible(page, page.getByRole("button", { name, exact: true }));
        await sheetShots(page, "ga-gorev-ekle", width, theme);
        await closeSheet(page);
      });
      await step(notes, "ga tamamla toast", async () => {
        await clickVisible(page, page.locator('main button[aria-label="Market alışverişi: tamamla"]'));
        await page.waitForTimeout(1200);
        await shot(page, "ga-toast-tamamlandi", width, theme);
        await page.waitForTimeout(500);
      });
      await step(notes, "ga önceki gün", async () => {
        await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior }));
        await clickVisible(page, page.getByRole("button", { name: "Önceki gün" }));
        await settle(page, 1500);
        await shot(page, "gunakisi-dun", width, theme, "ust");
        saveJson(shotName("gunakisi-dun", width, theme), { metrics: await measure(page) });
      });
      await step(notes, "ga sonraki boş gün", async () => {
        await clickVisible(page, page.getByRole("button", { name: "Sonraki gün" }));
        await page.waitForTimeout(500);
        await clickVisible(page, page.getByRole("button", { name: "Sonraki gün" }));
        await settle(page, 1500);
        await shot(page, "gunakisi-yarin-bos", width, theme, "ust");
      });
      blocked.push(...s.shield.blocked.map((b) => `dolu: ${b.category} ${b.method} ${b.rpc ?? b.table ?? new URL(b.url).pathname}`));
      await s.close();
    }

    {
      const s = await openScenario(browser, width, theme, "gunakisi-bos", { tasks: "real" });
      const { page } = s;
      await page.goto("/dashboard/day-flow", { waitUntil: "domcontentloaded" });
      await settle(page, 2500);
      await step(notes, "gunakisi-bos sayfa", () => fullPageAudit(page, "gunakisi-bos", width, theme));
      await s.close();
    }

    {
      const s = await openScenario(browser, width, theme, "gunakisi-aksam", { clock: EVENING, tasks: FULL_DAY });
      const { page } = s;
      await page.goto("/dashboard/day-flow", { waitUntil: "domcontentloaded" });
      await settle(page, 2500);
      await step(notes, "gunakisi-aksam ekran", async () => {
        await shot(page, "gunakisi-aksam", width, theme, "ust");
      });
      await s.close();
    }

    for (const state of [
      { name: "gunakisi-hata", options: { tasks: "error" as const }, wait: 6000 },
      { name: "gunakisi-yukleniyor", options: { tasks: "hang" as const }, wait: 0 },
    ]) {
      const s = await openScenario(browser, width, theme, state.name, state.options);
      const { page } = s;
      await page.goto("/dashboard/day-flow", { waitUntil: "domcontentloaded" });
      if (state.wait) await settle(page, state.wait);
      else await page.waitForTimeout(2500);
      await step(notes, `${state.name} ekran`, async () => {
        await shot(page, state.name, width, theme, "ust");
      });
      await s.close();
    }

    saveJson(`notlar-gunakisi__${width}__${theme}`, { notes, blocked, desktop });
  });
}
