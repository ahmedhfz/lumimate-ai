// Asistan: emülasyon kontrolü. Dokunmatik medya sorguları (hover:none / pointer:coarse) eşleşiyor mu, sabit katmanların
// (yazma alanı, alt nav, yapışık başlık bandı, alt solma bandı) gerçek zemin/opaklık değerleri ne.

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "../../fixtures.ts";
import { FAKE_THREAD_ID, fakeHistory } from "./fake-data.ts";
import { MEASURE_DIR, VIEWPORTS, gotoAssistant, openAssistant } from "./helpers.ts";

test("emülasyon ve sabit katman dolguları 393", async ({ browser }) => {
  const { context, page } = await openAssistant(browser, VIEWPORTS["393"], "light", { history: fakeHistory(FAKE_THREAD_ID) });
  try {
    await gotoAssistant(page);
    const info = await page.evaluate(() => {
      const css = (sel: string, props: string[]) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const s = getComputedStyle(el);
        return Object.fromEntries(props.map((p) => [p, s.getPropertyValue(p)]));
      };
      const fade = [...document.querySelectorAll("body *")].filter((el) => {
        const s = getComputedStyle(el);
        return s.position === "fixed" && s.pointerEvents === "none" && el.getBoundingClientRect().height > 60;
      });
      return {
        hoverNone: matchMedia("(hover: none)").matches,
        pointerCoarse: matchMedia("(pointer: coarse)").matches,
        composer: css('form[aria-label="Lumi\'ye mesaj"]', ["background-image", "background-color", "backdrop-filter", "class"]),
        composerClass: document.querySelector('form[aria-label="Lumi\'ye mesaj"]')?.className,
        nav: css('nav[aria-label="Ana menü"]', ["background-image", "background-color", "backdrop-filter", "opacity"]),
        navParentClass: document.querySelector('nav[aria-label="Ana menü"]')?.parentElement?.className,
        navChildren: [...(document.querySelector('nav[aria-label="Ana menü"]')?.querySelectorAll("*") ?? [])]
          .slice(0, 6)
          .map((el) => {
            const s = getComputedStyle(el);
            return { cls: (el as HTMLElement).className?.toString().slice(0, 80), bg: s.backgroundImage.slice(0, 120), bgc: s.backgroundColor };
          }),
        fixedFades: fade.map((el) => {
          const s = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          return { cls: (el as HTMLElement).className?.toString().slice(0, 60), top: r.top, h: r.height, bg: s.backgroundImage.slice(0, 160), opacity: s.opacity, z: s.zIndex };
        }),
      };
    });
    writeFileSync(join(MEASURE_DIR, "_kontrol-emulasyon.json"), JSON.stringify(info, null, 2));
  } finally {
    await context.close();
  }
});
