// Keşif: gerçek hesabın Ayarlar ekranı hangi durumda (tanıtım katmanı, takvim bağlantısı, bellek, bildirim durumu,
// bağlantı satırları). Yalnız okur; düğmelerden yalnız sekme değiştirilir.

import { test } from "../../fixtures.ts";
import { VIEWPORTS, measure, openAudit, saveData, settle, shieldSummary, shot } from "./kit.ts";

test.describe.configure({ mode: "serial" });

test("keşif 393 açık", async ({ browser }) => {
  test.setTimeout(180_000);
  const vp = VIEWPORTS["393"];
  const { context, page, shield } = await openAudit(browser, vp, "acik", "kesif");
  const apiLog: { method: string; path: string; status: number }[] = [];
  page.on("response", (response) => {
    const url = new URL(response.url());
    if (url.pathname.startsWith("/api/") || url.pathname.includes("/rest/v1/")) {
      apiLog.push({ method: response.request().method(), path: url.pathname, status: response.status() });
    }
  });

  await page.goto("/dashboard/settings", { waitUntil: "domcontentloaded" });
  await settle(page, 1500);
  const intro = await page.locator('[role="dialog"][aria-modal="true"]:not(.lm-sheet)').count();
  await shot(page, "kesif-genel", vp, "acik");
  const general = await page.evaluate(() => ({
    path: location.pathname + location.search,
    h1: document.querySelector("h1")?.textContent,
    sections: Array.from(document.querySelectorAll("main section h2")).map((h) => h.textContent),
    switches: Array.from(document.querySelectorAll('main [role="switch"]')).map((s) => ({
      label: document.getElementById(s.getAttribute("aria-labelledby") ?? "")?.textContent,
      checked: s.getAttribute("aria-checked"),
      disabled: (s as HTMLButtonElement).disabled,
    })),
    appearance: document.documentElement.dataset.appearance,
    density: document.documentElement.dataset.density,
  }));

  await page.getByRole("button", { name: "AI", exact: true }).click();
  await settle(page, 2500);
  await shot(page, "kesif-ai", vp, "acik");
  const ai = await page.evaluate(() => ({
    path: location.pathname + location.search,
    sections: Array.from(document.querySelectorAll("main section h2")).map((h) => h.textContent),
    connectionButtons: Array.from(document.querySelectorAll("#settings-ai-connections ~ div button, main section button")).map((b) => ({
      text: (b as HTMLElement).innerText.trim().slice(0, 40),
      label: b.getAttribute("aria-label")?.replace(/[^\s@]+@[^\s@]+/g, "<e-posta>").slice(0, 80),
    })),
    classSample: Array.from(document.querySelectorAll("main [class]"))
      .flatMap((el) => (typeof el.className === "string" ? el.className.split(/\s+/) : []))
      .filter((c) => /settings|notifications/i.test(c))
      .slice(0, 12),
  }));
  const metrics = await measure(page, { scope: "page", captureText: false });

  saveData("00-kesif.json", { intro, general, ai, apiLog, metrics, shield: shieldSummary(shield) });
  await context.close();
});
