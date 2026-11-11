import { expect, test } from "@playwright/test";
import { hasE2ECredentials, loginWithE2EUser } from "./helpers/auth";

test.describe("auth session routing", () => {
  test("oturumsuz kullanici ana rotada giris ekranina yonlenir", async ({ page }) => {
    await page.goto("/");

    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole("button", { name: /^Giriş Yap$/ })).toBeVisible();
  });

  // Google OAuth onay ekranındaki gizlilik bağlantısı: oturumsuz ve yönlendirmesiz açılmalı.
  test("oturumsuz kullanici gizlilik politikasini yonlendirmesiz acar", async ({ page, request }) => {
    const response = await request.get("/gizlilik", { maxRedirects: 0 });
    expect(response.status()).toBe(200);

    await page.goto("/gizlilik");
    await expect(page).toHaveURL(/\/gizlilik$/);
    await expect(page.getByRole("heading", { level: 1, name: "Gizlilik politikası" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "Google Takvim" })).toBeVisible();
  });

  test("/privacy kalici olarak /gizlilik adresine yonlenir", async ({ request }) => {
    const response = await request.get("/privacy", { maxRedirects: 0 });

    expect(response.status()).toBe(308);
    expect(new URL(response.headers().location ?? "", "http://localhost").pathname).toBe("/gizlilik");
  });

  test("giris ekrani gizlilik politikasina baglanir", async ({ page }) => {
    await page.goto("/login");

    await page.getByRole("link", { name: "Gizlilik politikası" }).click();
    await expect(page).toHaveURL(/\/gizlilik$/);
  });

  test.describe("authenticated session redirects", () => {
    test.skip(
      !hasE2ECredentials,
      "E2E_USER_EMAIL ve E2E_USER_PASSWORD olmadan authenticated E2E testleri skip edilir.",
    );

    test("gecerli session ile ana rota dashboard'a gider", async ({ page }) => {
      await loginWithE2EUser(page);

      await page.goto("/");

      await expect(page).toHaveURL(/\/dashboard\/today$/);
    });

    test("gecerli session ile login route dashboard'a gider", async ({ page }) => {
      await loginWithE2EUser(page);

      await page.goto("/login");

      await expect(page).toHaveURL(/\/dashboard\/today$/);
    });
  });
});
