// Duman testi: kayıtlı oturumla korumalı bir sayfa açılır, giriş ekranına düşülmez. `npm run session:smoke`.
// Oturum yoksa ya da ölmüşse global setup "yeniden giriş gerekli: npm run session:login" diyerek durur.

import { LOGIN_COMMAND } from "./session-store.ts";
import { expect, test } from "./fixtures.ts";

test("kayıtlı oturumla Bugün sayfası açılır", async ({ page, writeShield }) => {
  // Hazırlık sinyali `networkidle` değil (bu hedefte hiç oluşmaz): istemcinin görev okuması. Cevabın başarılı olması
  // access token'ın Supabase'de de geçtiğini gösterir.
  const tasksRead = page.waitForResponse((response) => response.url().includes("/rest/v1/rpc/list_tasks_in_date_range"), { timeout: 30_000 });
  const response = await page.goto("/dashboard/today", { waitUntil: "domcontentloaded" });
  const path = new URL(page.url()).pathname;

  expect(path, `Giriş ekranına düştü: oturum geçersiz. Yeniden giriş gerekli: ${LOGIN_COMMAND}`).not.toBe("/login");
  expect(path).toBe("/dashboard/today");
  expect(response?.status() ?? 0).toBeLessThan(400);
  await expect(page.locator("main").first()).toBeVisible();

  const read = await tasksRead;
  expect(read.status(), "Görev okuması reddedildi: access token geçersiz olabilir").toBeLessThan(400);
  expect(new URL(page.url()).pathname, "Yükleme sonrası oturum düştü").toBe("/dashboard/today");

  const summary = writeShield.blocked.map((entry) => `${entry.category} ${entry.method} ${entry.rpc ?? entry.table ?? new URL(entry.url).pathname}`);
  console.log(`[live] yazma kalkanı ${summary.length} isteği yuttu${summary.length ? `: ${summary.join(", ")}` : ""}`);
});
