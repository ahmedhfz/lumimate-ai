// Test hesabı: örnek veriyle DOLU hesapta ana ekranların 393 px görüntüleri (açık + koyu) ve basit kusur ölçümleri.
// `npm run test:live:test-account -- filled-screens.spec.ts`. Ön koşul: `npm run test-account:seed`.
//
// Yalnız gezinir: düğmelere basılmaz. Sayfaların kendi açılış yazmaları (ör. ensure_recurring_tasks) test hesabına
// gerçekten gider; model uçları kapalıdır (yutulanlar raporlanır). Ölçümler: yatay taşma, konsol hataları, 4xx/5xx
// cevaplar. Görüntüler `.claude/arastirma/test-hesabi/dolu/` altına (repoya girmez).

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, newTestAccountContext, testAccountTest as test } from "../fixtures.ts";
import { repoRoot } from "../paths.ts";

const SHOTS = join(repoRoot(), ".claude", "arastirma", "test-hesabi", "dolu");
mkdirSync(SHOTS, { recursive: true });

const SCREENS = [
  { name: "bugun", path: "/dashboard/today" },
  { name: "plan", path: "/dashboard/plan" },
  { name: "gunun-akisi", path: "/dashboard/day-flow" },
  { name: "beslenme", path: "/dashboard/nutrition" },
  { name: "ilerleme", path: "/dashboard/progress" },
] as const;

const THEMES = [
  { name: "acik", mode: "Aydınlık" },
  { name: "koyu", mode: "Karanlık" },
] as const;

test("dolu hesapta ana ekranlar 393 px (açık + koyu)", async ({ browser, testAccount }) => {
  test.setTimeout(300_000);
  const findings: string[] = [];

  for (const theme of THEMES) {
    const { context, shield } = await newTestAccountContext(browser, testAccount, {
      viewport: { width: 393, height: 873 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 3,
      locale: "tr-TR",
      timezoneId: "Europe/Istanbul",
      reducedMotion: "reduce",
      label: `dolu ekranlar 393 ${theme.name}`,
    });
    await context.addInitScript((mode: string) => {
      try {
        const raw = window.localStorage.getItem("lumimate:settings");
        const stored = raw ? JSON.parse(raw) : {};
        stored.appearanceMode = mode;
        window.localStorage.setItem("lumimate:settings", JSON.stringify(stored));
      } catch {
        // yok say
      }
    }, theme.mode);

    try {
      for (const screen of SCREENS) {
        const page = await context.newPage();
        page.setDefaultTimeout(25_000);
        const consoleErrors: string[] = [];
        const badResponses: string[] = [];
        page.on("console", (message) => {
          if (message.type() === "error") consoleErrors.push(message.text().slice(0, 160));
        });
        page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message.slice(0, 160)}`));
        page.on("response", (response) => {
          if (response.status() < 400) return;
          if (response.headers()["x-lumimate-write-shield"]) return;
          const url = new URL(response.url());
          badResponses.push(`${response.status()} ${response.request().method()} ${url.origin === new URL(page.url() || "http://x").origin ? url.pathname : url.host + url.pathname}`);
        });

        await page.goto(screen.path, { waitUntil: "domcontentloaded" });
        expect(new URL(page.url()).pathname, "Giriş ekranına düştü: test oturumu geçersiz").toBe(screen.path);
        await page.locator("main").first().waitFor({ state: "visible", timeout: 30_000 });
        await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
        await page.waitForTimeout(1_200);

        const overflow = await page.evaluate(() => {
          const width = document.documentElement.clientWidth;
          const wide = [...document.querySelectorAll<HTMLElement>("main *")]
            .filter((node) => {
              const rect = node.getBoundingClientRect();
              return rect.width > 0 && (rect.right > width + 1 || rect.left < -1) && getComputedStyle(node).position !== "fixed";
            })
            .filter((node) => !node.closest("[data-swipe-ignore], [aria-hidden='true'], .sr-only"))
            .slice(0, 5)
            .map((node) => `${node.tagName.toLowerCase()}.${String(node.className).split(" ").slice(0, 2).join(".")} (${Math.round(node.getBoundingClientRect().left)}→${Math.round(node.getBoundingClientRect().right)})`);
          return { scrollWidth: document.documentElement.scrollWidth, width, wide };
        });

        await page.screenshot({ path: join(SHOTS, `${screen.name}__393__${theme.name}.png`), scale: "css", animations: "disabled" });
        await page.screenshot({ path: join(SHOTS, `${screen.name}__393__${theme.name}__tam.png`), fullPage: true, scale: "css", animations: "disabled" });

        const line = [
          `${screen.name} ${theme.name}`,
          overflow.scrollWidth > overflow.width ? `YATAY TAŞMA ${overflow.scrollWidth}>${overflow.width}` : "taşma yok",
          overflow.wide.length ? `taşan öğeler: ${overflow.wide.join("; ")}` : "",
          consoleErrors.length ? `konsol hatası ${consoleErrors.length}: ${[...new Set(consoleErrors)].slice(0, 3).join(" | ")}` : "konsol temiz",
          badResponses.length ? `4xx/5xx: ${[...new Set(badResponses)].join(", ")}` : "",
        ]
          .filter(Boolean)
          .join(" · ");
        console.log(`[dolu] ${line}`);
        findings.push(line);
        await page.close();
      }

      const blocked = [...new Set(shield.blocked.map((entry) => `${entry.category} ${new URL(entry.url).pathname}`))];
      const passed = [...new Set(shield.passed.map((entry) => entry.rpc ?? entry.table ?? entry.path))];
      console.log(`[dolu] ${theme.name}: geçen yazmalar ${JSON.stringify(passed)}; yutulanlar ${JSON.stringify(blocked)}`);
      expect(shield.violations).toEqual([]);
    } finally {
      await context.close();
    }
  }

  await test.info().attach("dolu-ekranlar.txt", { body: findings.join("\n"), contentType: "text/plain" });
});
