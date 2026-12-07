// Asistan: ek doğrulamalar. (1) Çevrimdışı şeridi en üstte ve kaydırılmışken başlık düğmelerini örtüyor mu, (2) "Geri al"
// düğmesinin alt kısmını hangi öğe örtüyor, (3) masaüstünde ilk açılışta son satırın kesik kalması (günlük hak satırının
// geç gelmesi) yeniden üretilebiliyor mu. Sahte geçmiş (GET /api/ai/chat) kullanılır; yazma yok.

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "../../fixtures.ts";
import { FAKE_THREAD_ID, fakeHistory } from "./fake-data.ts";
import { MEASURE_DIR, VIEWPORTS, capture, gotoAssistant, openAssistant, shotName } from "./helpers.ts";

test("çevrimdışı şeridi ve başlık düğmeleri 393", async ({ browser }) => {
  const vp = VIEWPORTS["393"];
  const { context, page } = await openAssistant(browser, vp, "light", { history: fakeHistory(FAKE_THREAD_ID) });
  const out: Record<string, unknown> = {};
  try {
    await gotoAssistant(page);
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await page.waitForTimeout(2000);
    const probe = () =>
      page.evaluate(() => {
        const res: Record<string, unknown> = { scrollY: Math.round(window.scrollY) };
        for (const name of ["Yeni sohbet", "Sohbet geçmişini aç"]) {
          const el = document.querySelector(`button[aria-label="${name}"]`) as HTMLElement | null;
          if (!el) continue;
          const r = el.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          res[name] = {
            rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
            hitIsSelf: hit === el || el.contains(hit),
            hitBy: hit ? `${hit.tagName}.${String((hit as HTMLElement).className).slice(0, 80)} "${(hit as HTMLElement).innerText?.slice(0, 40) ?? ""}"` : null,
          };
        }
        const strip = [...document.querySelectorAll("body *")].find((el) => (el as HTMLElement).innerText?.trim().startsWith("Çevrimdışı"));
        if (strip) {
          const r = strip.getBoundingClientRect();
          res.strip = [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)];
        }
        return res;
      });
    out.atBottom = await probe();
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.waitForTimeout(400);
    out.atTop = await probe();
    await capture(page, shotName("cevrimdisi-ust", vp, "light"));
    await page.evaluate(() => window.scrollTo({ top: 600, behavior: "instant" }));
    await page.waitForTimeout(400);
    out.atMiddle = await probe();
    await capture(page, shotName("cevrimdisi-orta", vp, "light"));
    await context.setOffline(false);
  } finally {
    writeFileSync(join(MEASURE_DIR, "_ek-cevrimdisi.json"), JSON.stringify(out, null, 2));
    await context.close();
  }
});

test("Geri al düğmesinin örtülen kısmı 393", async ({ browser }) => {
  const { context, page } = await openAssistant(browser, VIEWPORTS["393"], "light", { history: fakeHistory(FAKE_THREAD_ID) });
  try {
    await gotoAssistant(page);
    const undo = page.getByRole("button", { name: /^Geri al: Görev eklendi/ });
    await undo.scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy({ top: -200, behavior: "instant" }));
    await page.waitForTimeout(300);
    const info = await undo.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const samples: Record<string, string> = {};
      for (const dy of [2, 6, 10, 22, 34, 38, 42]) {
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + dy);
        samples[`y+${dy}`] = hit === el || el.contains(hit) ? "self" : `${hit?.tagName}.${String((hit as HTMLElement)?.className).slice(0, 70)}`;
      }
      return { rect: [r.left, r.top, r.width, r.height], samples };
    });
    writeFileSync(join(MEASURE_DIR, "_ek-geri-al.json"), JSON.stringify(info, null, 2));
  } finally {
    await context.close();
  }
});

test("masaüstü ilk açılış: son satır ve günlük hak satırı 1280", async ({ browser }) => {
  const vp = VIEWPORTS["1280"];
  const { context, page } = await openAssistant(browser, vp, "light", { history: fakeHistory(FAKE_THREAD_ID) });
  try {
    await gotoAssistant(page, { settle: 2500 });
    const info = await page.evaluate(() => {
      const log = document.querySelector('[aria-label="Mesajlar"]') as HTMLElement;
      const r = log.getBoundingClientRect();
      const last = log.querySelector(":scope > div > div")?.lastElementChild?.getBoundingClientRect();
      return {
        logBottom: Math.round(r.bottom),
        lastBottom: last ? Math.round(last.bottom) : null,
        distanceFromEnd: Math.round(log.scrollHeight - log.scrollTop - log.clientHeight),
      };
    });
    writeFileSync(join(MEASURE_DIR, "_ek-masaustu-ilk-acilis.json"), JSON.stringify(info, null, 2));
  } finally {
    await context.close();
  }
});
