// Yüzey açma ve ekran görüntüsü yardımcıları (matris spec'leri ortak kullanır).
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { measure, measureSheet, MEASURE_DIR, shoot, type Theme, type Viewport } from "./helpers.ts";

export const HIDE_NAV = 'nav[aria-label="Ana menü"]{visibility:hidden !important}';

export async function scrollTo(page: Page, where: "top" | "bottom" | number) {
  await page.evaluate((target) => {
    const max = document.documentElement.scrollHeight;
    window.scrollTo(0, target === "top" ? 0 : target === "bottom" ? max : target);
  }, where);
  await page.waitForTimeout(450);
}

/** Sayfa: ilk ekran, (uzunsa) orta, en alt ve gezinme gizli tam sayfa. */
export async function shootPage(page: Page, surface: string, vp: Viewport, theme: Theme) {
  await scrollTo(page, "top");
  await shoot(page, surface, vp, theme);
  await measure(page, `${surface}__${vp.name}__${theme}`);
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  if (height > vp.height * 2.1) {
    await scrollTo(page, vp.height - 140);
    await shoot(page, surface, vp, theme, { suffix: "__orta" });
  }
  if (height > vp.height + 20) {
    await scrollTo(page, "bottom");
    await shoot(page, surface, vp, theme, { suffix: "__alt" });
    const clearance = await bottomClearance(page);
    writeFileSync(join(MEASURE_DIR, `${surface}__${vp.name}__${theme}__alt.json`), JSON.stringify(clearance, null, 2));
  }
  await scrollTo(page, "top");
  await page.screenshot({ path: join(MEASURE_DIR, "..", `${surface}__${vp.name}__${theme}__tam.png`), fullPage: true, scale: "css", animations: "disabled", style: HIDE_NAV });
}

/** En altta: ana içeriğin son öğesi ile alt gezinme arasındaki boşluk (negatifse içerik altında kalıyor). */
export async function bottomClearance(page: Page) {
  return page.evaluate(() => {
    const nav = document.querySelector('nav[aria-label="Ana menü"]');
    const main = document.querySelector("main");
    if (!main) return null;
    let maxBottom = 0;
    for (const el of Array.from(main.querySelectorAll("*"))) {
      const rect = el.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) continue;
      if (getComputedStyle(el).visibility === "hidden") continue;
      maxBottom = Math.max(maxBottom, rect.bottom);
    }
    const navRect = nav?.getBoundingClientRect();
    return {
      vh: window.innerHeight,
      contentBottom: Math.round(maxBottom),
      navTop: navRect ? Math.round(navRect.top) : null,
      navVisible: Boolean(navRect && navRect.height > 0 && getComputedStyle(nav!).visibility !== "hidden"),
      clearance: navRect && navRect.height > 0 ? Math.round(navRect.top - maxBottom) : Math.round(window.innerHeight - maxBottom),
    };
  });
}

/** En üstteki görünür paneli işaretler (ölçüm kökü). */
export async function markTopDialog(page: Page) {
  return page.evaluate(() => {
    document.querySelectorAll("[data-audit-root]").forEach((el) => el.removeAttribute("data-audit-root"));
    const dialogs = Array.from(document.querySelectorAll('[role="dialog"]')).filter((d) => {
      const rect = d.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && !d.closest("[inert]");
    });
    const top = dialogs.at(-1);
    top?.setAttribute("data-audit-root", "");
    return Boolean(top);
  });
}

/** Paneli (ve kayan iç öğelerini) aşağı kaydırır. */
export async function scrollDialog(page: Page, where: "top" | "bottom" | "middle") {
  await page.evaluate((target) => {
    const root = document.querySelector("[data-audit-root]");
    if (!root) return;
    const scrollers = [root, ...Array.from(root.querySelectorAll("*"))].filter((el) => {
      const s = getComputedStyle(el);
      return (s.overflowY === "auto" || s.overflowY === "scroll") && el.scrollHeight > el.clientHeight + 1;
    });
    // Panel belgenin kendisini kaydırıyorsa (iç kaydırıcı yok) pencere kayar.
    if (scrollers.length === 0) {
      window.scrollTo(0, target === "top" ? 0 : target === "bottom" ? document.documentElement.scrollHeight : document.documentElement.scrollHeight / 2);
      return;
    }
    for (const el of scrollers) {
      el.scrollTop = target === "top" ? 0 : target === "bottom" ? el.scrollHeight : (el.scrollHeight - el.clientHeight) / 2;
    }
  }, where);
  await page.waitForTimeout(450);
}

/** Panel: üst, (kayıyorsa) orta ve alt görüntü + panel ölçümü. */
export async function shootSheet(page: Page, surface: string, vp: Viewport, theme: Theme) {
  await page.waitForTimeout(500);
  await markTopDialog(page);
  await shoot(page, surface, vp, theme);
  await measure(page, `${surface}__${vp.name}__${theme}`, "[data-audit-root]");
  const info = (await measureSheet(page, `${surface}__${vp.name}__${theme}`)) as { scrollers?: { sh: number; ch: number }[] };
  const scrolls = (info.scrollers ?? []).some((s) => s.sh > s.ch + 40);
  if (scrolls) {
    const deep = (info.scrollers ?? []).some((s) => s.sh > s.ch * 2);
    if (deep) {
      await scrollDialog(page, "middle");
      await shoot(page, surface, vp, theme, { suffix: "__orta" });
    }
    await scrollDialog(page, "bottom");
    await shoot(page, surface, vp, theme, { suffix: "__alt" });
    await scrollDialog(page, "top");
  }
}

export async function closeTopSheet(page: Page) {
  await page.keyboard.press("Escape");
  await page.waitForTimeout(700);
}

export const MEAL_TEXT = "sabah menemen, 3 haşlanmış yumurta, kaşarlı sucuklu tost, 2 çay ve bir portakal suyu";

/** "Yazarak ekle" → cümle → "Lumi ile ayrıştır" (cevap sahte, installFakeParse) → taslak listesi. */
export async function openParsedDraft(page: Page, text = MEAL_TEXT) {
  await page.getByRole("button", { name: "Yazarak ekle" }).click();
  const box = page.getByRole("dialog", { name: "Öğün ekle" }).locator("textarea");
  await box.waitFor({ state: "visible" });
  await box.fill(text);
  await page.getByRole("button", { name: "Lumi ile ayrıştır" }).click();
  await page.getByText(/^\d+ kalem$/).first().waitFor({ state: "visible", timeout: 15_000 });
  await page.waitForTimeout(600);
}

/** Yüzey adımı: hata olursa kaydedilir, sıradaki yüzeye geçilir. */
export async function step(errors: string[], name: string, fn: () => Promise<void>) {
  try {
    await fn();
  } catch (error) {
    errors.push(`${name}: ${(error as Error).message.split("\n")[0]}`);
  }
}
