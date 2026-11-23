// Kamera sonucu "sonra" doğrulaması (N-01, N-06, N-13): Chromium sahte kamerası, tabak/etiket analizi SAHTE cevapla
// (/api/nutrition/parse daima route.fulfill, gerçek uca gitmez). Görüntü ve ölçümler sonra/beslenme/ altına.
// Seçim: SONRA_VPS=360a,393a (genişlik + a/k tema).
import type { Page } from "@playwright/test";
import { test } from "../../fixtures.ts";
import { openPage, type Theme, type Viewport, VIEWPORTS } from "./helpers.ts";
import { PARSE_PLATE } from "./fake-data.ts";
import { step } from "./shared.ts";
import { probe, save, scrollRoot, shot } from "./sonra-kit.ts";

test.use({ launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } });

// 5 kalemli tabak: denetimdeki 4 kalem 393'te sığıyordu; beşinci kalem ana eylemin kart altında kalıp kalmadığını sınar.
const PLATE_FIVE = {
  ...PARSE_PLATE,
  items: [
    ...PARSE_PLATE.items,
    { ...PARSE_PLATE.items[2], name: "Ayran", quantity: 1, unit: "bardak", grams: 200, kcal: 76, protein_g: 3.4, carbs_g: 5.2, fat_g: 4, grams_estimated: true },
  ],
};

async function fakeParse(page: Page, body: unknown) {
  await page.route("**/api/nutrition/parse", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) }));
}

async function shootPlate(page: Page) {
  await page.goto("/dashboard/nutrition?add=meal&method=camera", { waitUntil: "domcontentloaded" });
  await page.getByRole("dialog", { name: "Öğün kamerası" }).waitFor({ timeout: 30_000 });
  await page.waitForTimeout(2500);
  await page.getByRole("button", { name: "Tabağın fotoğrafını çek" }).click();
  await page.locator('[aria-label="Kamera sonucu"]').first().waitFor({ timeout: 20_000 });
  await page.waitForTimeout(1500);
}

const CARD = '[aria-label="Kamera sonucu"]';

const RUNS: [Viewport, Theme][] = [
  [VIEWPORTS.m360, "acik"],
  [VIEWPORTS.m393, "acik"],
  [VIEWPORTS.m412, "acik"],
  [VIEWPORTS.t768, "acik"],
  [VIEWPORTS.d1280, "acik"],
  [VIEWPORTS.m393, "koyu"],
  [VIEWPORTS.m360, "koyu"],
];

const VPS = process.env.SONRA_VPS?.split(",").filter(Boolean) ?? null;

for (const [vp, theme] of RUNS) {
  const code = `${vp.name}${theme === "acik" ? "a" : "k"}`;
  if (VPS && !VPS.includes(code)) continue;
  test(`sonra kamera ${vp.name} ${theme}`, async ({ browser }) => {
    test.setTimeout(400_000);
    const errors: string[] = [];
    for (const [surface, body] of [
      ["kamera-sonuc", PARSE_PLATE],
      ["kamera-sonuc-5", PLATE_FIVE],
    ] as const) {
      const { context, shield, page } = await openPage(browser, vp, theme, `sonra ${surface}`);
      await context.grantPermissions(["camera", "microphone"]).catch(() => undefined);
      await fakeParse(page, body);
      await step(errors, surface, async () => {
        await shootPlate(page);
        await shot(page, surface, vp, theme);
        const top = await probe(page, CARD);
        await scrollRoot(page, CARD, "bottom");
        await shot(page, surface, vp, theme, "__alt");
        const bottom = await probe(page, CARD);
        save(surface, vp, theme, { top, bottom: { scroller: (bottom as { scroller?: unknown }).scroller, dock: (bottom as { dock?: unknown }).dock } });
      });
      const blocked = shield.blocked.filter((b) => b.category !== "telemetry").map((b) => `${b.category} ${b.method} ${b.rpc ?? b.table ?? new URL(b.url).pathname}`);
      save(`_kalkan__${surface}`, vp, theme, { blocked });
      // Gecikmeli okuma yamaları (ör. yükleniyor) context kapanırken uçuşta kalmasın.
      await page.unrouteAll({ behavior: "ignoreErrors" });
      await context.close();
    }
    save("_hatalar_kamera", vp, theme, { errors });
  });
}
