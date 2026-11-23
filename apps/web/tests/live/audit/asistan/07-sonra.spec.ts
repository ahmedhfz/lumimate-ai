// Asistan: UI denetimi düzeltmelerinin "sonra" doğrulaması. /api/ai/** hiç gerçek uca gitmez (aiGuard: okumalar sahte,
// geri kalanı 503; POST /api/ai/chat sayfa içi sahte akışa bağlı değil, hiç gönderilmez). Sahte geçmiş fake-data.ts'ten.
// Çıktı klasörünü ASISTAN_SHOT_DIR / ASISTAN_MEASURE_DIR verir (önce görüntüleri ezilmesin):
//   ASISTAN_SHOT_DIR=.claude/arastirma/ui-denetim/sonra/asistan ASISTAN_MEASURE_DIR=test-results/fix-asistan/olcum
//   LIVE_BASE_URL=http://localhost:3001 npx playwright test --config tests/live/playwright.config.ts audit/asistan/07-sonra

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { test } from "../../fixtures.ts";
import { FAKE_THREAD_ID, fakeHistory } from "./fake-data.ts";
import {
  MEASURE_DIR,
  VIEWPORTS,
  capture,
  gotoAssistant,
  openAssistant,
  shotName,
  shoot,
  type Theme,
  type Viewport,
} from "./helpers.ts";

const MULTILINE = [
  "Yarın için şunları ekle:",
  "- Sabah 8'de koşu",
  "- 10:00 diş randevusu",
  "- Öğlen annemi ara",
  "- 15:00 rapor taslağı",
  "- Akşam market alışverişi",
  "- 22:00 kitap okuma",
].join("\n");

function saveJson(name: string, data: unknown) {
  writeFileSync(join(MEASURE_DIR, `${name}.json`), JSON.stringify(data, null, 2));
}

/** Mesaj akışında metni içeren en içteki öğeyi, üst kenarı pencerenin `y` pikseline gelecek şekilde kaydırır (mobil). */
async function scrollTextTo(page: Page, text: string, y: number) {
  await page.evaluate(
    ({ text, y }) => {
      const nodes = [...document.querySelectorAll('[aria-label="Mesajlar"] *')] as HTMLElement[];
      const el = nodes.reverse().find((node) => node.innerText?.includes(text));
      if (!el) throw new Error(`Bulunamadı: ${text}`);
      window.scrollBy({ top: el.getBoundingClientRect().top - y, behavior: "instant" });
    },
    { text, y },
  );
  await page.waitForTimeout(250);
}

/** Sabit alt bölgenin ölçüsü: yazma alanı, nav, aradaki yarık ve DPR (piksel analizi için). */
async function bottomZone(page: Page) {
  return page.evaluate(() => {
    const rect = (sel: string) => {
      const r = document.querySelector(sel)?.getBoundingClientRect();
      return r ? { top: r.top, bottom: r.bottom, left: r.left, right: r.right } : null;
    };
    return {
      dpr: window.devicePixelRatio,
      vw: window.innerWidth,
      vh: window.innerHeight,
      composer: rect('form[aria-label="Lumi\'ye mesaj"]'),
      nav: rect('nav[aria-label="Ana menü"]'),
    };
  });
}

const PHONES: [Viewport, Theme][] = [
  [VIEWPORTS["360"], "light"],
  [VIEWPORTS["393"], "light"],
  [VIEWPORTS["412"], "light"],
  [VIEWPORTS["768"], "light"],
  [VIEWPORTS["393"], "dark"],
];

for (const [vp, theme] of PHONES) {
  test(`sonra: sohbet ve alt bölge ${vp.name} ${theme}`, async ({ browser }) => {
    const { context, page } = await openAssistant(browser, vp, theme, { aiGuard: true, history: fakeHistory(FAKE_THREAD_ID) });
    try {
      await gotoAssistant(page, { settle: 1500 });
      await capture(page, shotName("sohbet", vp, theme, "son"), { extra: { zone: await bottomZone(page) } });

      await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
      await page.waitForTimeout(300);
      await capture(page, shotName("sohbet", vp, theme, "bas"), { extra: { zone: await bottomZone(page) } });

      // A-2: mor kullanıcı balonu yazma alanının ve nav'ın arkasından geçerken (yarık ve nav altı).
      const zone = await bottomZone(page);
      if (zone.composer) {
        await scrollTextTo(page, "Toplantıyı takvime de ekle", zone.composer.top + 20);
        await capture(page, shotName("yarik", vp, theme), { extra: { zone: await bottomZone(page) } });
      }

      // A-11: liste, tablo, kod.
      await scrollTextTo(page, "Her gün en az 2 litre", 260);
      await capture(page, shotName("markdown", vp, theme));

      // A-5 / A-9: yapıldı kartları ve "Geri al" vuruş alanı.
      await scrollTextTo(page, "Su yazıldı", 300);
      await capture(page, shotName("kartlar", vp, theme));
      const undo = await page.getByRole("button", { name: /^Geri al: Görev eklendi/ }).evaluate((el) => {
        const r = el.getBoundingClientRect();
        const samples: Record<string, string> = {};
        for (const dy of [2, 6, 10, 22, 34, 38, 42]) {
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + dy);
          samples[`y+${dy}`] = hit === el || el.contains(hit) ? "self" : `${hit?.tagName}.${String((hit as HTMLElement)?.className).slice(0, 60)}`;
        }
        return { rect: [r.left, r.top, r.width, r.height], samples };
      });
      saveJson(shotName("geri-al", vp, theme), undo);

      // A-14: kaynak kartı.
      await scrollTextTo(page, "Kaynaklar", 260);
      await capture(page, shotName("kaynaklar", vp, theme));

      // A-3: kısa pencere (klavye taklidi), yazma alanında odak, sona kaydırılmış.
      await page.setViewportSize({ width: vp.width, height: 450 });
      await page.getByRole("textbox", { name: "Mesaj" }).focus();
      await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
      await page.waitForTimeout(500);
      await capture(page, shotName("klavye", vp, theme), { extra: { zone: await bottomZone(page) } });
      await page.evaluate(() => window.scrollBy({ top: -260, behavior: "instant" }));
      await page.waitForTimeout(300);
      await shoot(page, shotName("klavye-yukari", vp, theme));
    } finally {
      await context.close();
    }
  });
}

const EMPTY: [Viewport, Theme][] = [
  [VIEWPORTS["360"], "light"],
  [VIEWPORTS["393"], "light"],
  [VIEWPORTS["393"], "dark"],
  [VIEWPORTS["768"], "light"],
];

for (const [vp, theme] of EMPTY) {
  test(`sonra: boş sohbet ve klavye ${vp.name} ${theme}`, async ({ browser }) => {
    const { context, page } = await openAssistant(browser, vp, theme, { aiGuard: true });
    try {
      await gotoAssistant(page);
      await capture(page, shotName("bos", vp, theme));
      await page.setViewportSize({ width: vp.width, height: 450 });
      await page.waitForTimeout(400);
      await capture(page, shotName("klavye-bos", vp, theme));
      await page.getByRole("textbox", { name: "Mesaj" }).focus();
      await page.waitForTimeout(400);
      const prompts = await page.evaluate(() => {
        const composer = document.querySelector('form[aria-label="Lumi\'ye mesaj"]')?.getBoundingClientRect();
        const chips = [...document.querySelectorAll('[aria-label="Hızlı komutlar"] button')].map((el) => {
          const r = el.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return { top: Math.round(r.top), bottom: Math.round(r.bottom), hitIsSelf: hit === el || el.contains(hit) };
        });
        return { composerTop: composer ? Math.round(composer.top) : null, chips };
      });
      await capture(page, shotName("klavye-bos-odak", vp, theme), { extra: { prompts } });
    } finally {
      await context.close();
    }
  });
}

const PANEL: [Viewport, Theme][] = [
  [VIEWPORTS["360"], "light"],
  [VIEWPORTS["393"], "light"],
  [VIEWPORTS["393"], "dark"],
  [VIEWPORTS["768"], "light"],
  [VIEWPORTS["1280"], "light"],
  [VIEWPORTS["1280"], "dark"],
];

for (const [vp, theme] of PANEL) {
  test(`sonra: geçmiş paneli ${vp.name} ${theme}`, async ({ browser }) => {
    const { context, page } = await openAssistant(browser, vp, theme, { aiGuard: true, history: fakeHistory(FAKE_THREAD_ID) });
    const desktop = vp.width >= 1024;
    const sheet = page.locator('.lm-sheet[data-state="open"]');
    const panelRect = () =>
      sheet.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const search = el.querySelector('input[type="search"]')?.getBoundingClientRect();
        const title = el.querySelector("h2")?.getBoundingClientRect();
        return {
          top: Math.round(r.top),
          bottom: Math.round(r.bottom),
          h: Math.round(r.height),
          searchTop: search ? Math.round(search.top) : null,
          titleTop: title ? Math.round(title.top) : null,
        };
      });
    try {
      await gotoAssistant(page);
      if (desktop) {
        await capture(page, shotName("sohbetler-karti", vp, theme));
        await page.getByRole("button", { name: /sohbetini sil/ }).first().click();
        await page.waitForTimeout(300);
        await capture(page, shotName("sohbetler-karti-sil-onayi", vp, theme));
        await page.getByRole("button", { name: "Vazgeç" }).first().click();
        await page.getByRole("button", { name: "Tüm sohbet geçmişi" }).click();
      } else {
        await page.getByRole("button", { name: "Sohbet geçmişini aç" }).click();
      }
      await sheet.waitFor();
      await page.waitForTimeout(700);
      const top = await panelRect();
      await capture(page, shotName("gecmis-panel", vp, theme));

      // A-6: liste en alta kayınca başlık, "Yeni sohbet" ve arama yerinde kalır.
      await sheet.evaluate((el) => {
        const list = [...el.querySelectorAll("*")].find((node) => getComputedStyle(node).overflowY === "auto" && node.scrollHeight > node.clientHeight);
        if (list) list.scrollTop = list.scrollHeight;
      });
      await page.waitForTimeout(300);
      const bottom = await panelRect();
      await capture(page, shotName("gecmis-panel", vp, theme, "alt"));
      await sheet.evaluate((el) => {
        for (const node of el.querySelectorAll("*")) node.scrollTop = 0;
      });

      await sheet.getByRole("button", { name: /sohbetini sil/ }).click();
      await page.waitForTimeout(300);
      await capture(page, shotName("gecmis-panel-sil-onayi", vp, theme));
      await sheet.getByRole("button", { name: "Vazgeç" }).click();

      // A-13: arama; eşleşme yokken panel boyu ve uygulamanın temizle düğmesi.
      const search = sheet.getByRole("searchbox", { name: "Sohbetlerde ara" });
      await search.fill("plan");
      await page.waitForTimeout(300);
      await capture(page, shotName("gecmis-panel-arama", vp, theme));
      await search.fill("zzzz");
      await page.waitForTimeout(300);
      const empty = await panelRect();
      await capture(page, shotName("gecmis-panel-arama-yok", vp, theme));
      await sheet.getByRole("button", { name: "Aramayı temizle" }).click();
      await page.waitForTimeout(300);
      const cleared = await panelRect();
      saveJson(shotName("gecmis-panel-boy", vp, theme), { top, bottom, empty, cleared });
    } finally {
      await context.close();
    }
  });
}

const COMPOSER: [Viewport, Theme][] = [
  [VIEWPORTS["360"], "light"],
  [VIEWPORTS["393"], "light"],
  [VIEWPORTS["393"], "dark"],
  [VIEWPORTS["1280"], "light"],
];

for (const [vp, theme] of COMPOSER) {
  test(`sonra: yazma alanı çok satır ve sayaç ${vp.name} ${theme}`, async ({ browser }) => {
    const { context, page } = await openAssistant(browser, vp, theme, { aiGuard: true, history: fakeHistory(FAKE_THREAD_ID) });
    const desktop = vp.width >= 1024;
    try {
      await gotoAssistant(page);
      const box = page.getByRole("textbox", { name: "Mesaj" });
      await box.fill(MULTILINE);
      await page.waitForTimeout(400);
      if (!desktop) await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
      await page.waitForTimeout(300);
      await capture(page, shotName("cok-satir", vp, theme));
      await box.fill("Uzun bir metin. ".repeat(68).slice(0, 1080));
      await page.waitForTimeout(400);
      const field = await box.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const counter = el.closest("form")?.querySelector("span[id]")?.getBoundingClientRect();
        return {
          textW: Math.round(r.width),
          textH: Math.round(r.height),
          counter: counter ? { top: Math.round(counter.top), left: Math.round(counter.left), w: Math.round(counter.width) } : null,
        };
      });
      await capture(page, shotName("sayac", vp, theme), { extra: { field } });
      if (!desktop) {
        await box.fill("Yarın için şunları ekle:\n- 10:00 diş randevusu\n- Akşam market");
        await page.setViewportSize({ width: vp.width, height: 450 });
        await box.focus();
        await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
        await page.waitForTimeout(500);
        await capture(page, shotName("klavye-cok-satir", vp, theme));
      }
    } finally {
      await context.close();
    }
  });
}

for (const theme of ["light", "dark"] as Theme[]) {
  test(`sonra: masaüstü sohbet 1280 ${theme}`, async ({ browser }) => {
    const vp = VIEWPORTS["1280"];
    const { context, page } = await openAssistant(browser, vp, theme, { aiGuard: true, history: fakeHistory(FAKE_THREAD_ID) });
    const scrollLog = (top: number | "end") =>
      page.evaluate((value) => {
        const log = document.querySelector('[aria-label="Mesajlar"]') as HTMLElement;
        log.scrollTop = value === "end" ? log.scrollHeight : value;
      }, top);
    try {
      await gotoAssistant(page, { settle: 2500 });
      await capture(page, shotName("masaustu", vp, theme, "son"));

      // A-7: eski cevabın üzerine gelince Kopyala ikonu sütunun yanında belirir; aralıklar eşit.
      await scrollLog(0);
      await page.waitForTimeout(300);
      await capture(page, shotName("masaustu", vp, theme, "bas"));
      const old = page.locator('[aria-label="Mesajlar"]').getByText("Ekledim. Randevuyu yarın sabaha koydum", { exact: false });
      await old.scrollIntoViewIfNeeded();
      await old.hover();
      await page.waitForTimeout(400);
      await capture(page, shotName("masaustu-kopyala", vp, theme));

      await page.locator('[aria-label="Mesajlar"]').getByText("Her gün en az 2 litre", { exact: false }).scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      await capture(page, shotName("masaustu-markdown", vp, theme));
      await page.locator('[aria-label="Mesajlar"]').getByText("Kaynaklar", { exact: true }).scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      await capture(page, shotName("masaustu-kartlar", vp, theme));
    } finally {
      await context.close();
    }
  });
}
