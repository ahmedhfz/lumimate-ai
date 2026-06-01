import { expect, test, type Page } from "@playwright/test";

export const hasE2ECredentials = Boolean(process.env.E2E_USER_EMAIL && process.env.E2E_USER_PASSWORD);

export async function loginWithE2EUser(page: Page) {
  const email = process.env.E2E_USER_EMAIL;
  const password = process.env.E2E_USER_PASSWORD;

  test.skip(!email || !password, "E2E_USER_EMAIL ve E2E_USER_PASSWORD olmadan authenticated E2E testleri skip edilir.");

  await page.goto("/login");
  await page.getByPlaceholder("E-Posta").fill(email);
  await page.getByPlaceholder("Şifre").fill(password);
  await page.getByRole("button", { name: /^Giriş Yap$/ }).click();

  await page.waitForURL("**/dashboard/today", { timeout: 30_000 });
  await expect(page.getByRole("heading", { name: /Gün Arkadaşım/i })).toBeVisible({ timeout: 30_000 });
}
