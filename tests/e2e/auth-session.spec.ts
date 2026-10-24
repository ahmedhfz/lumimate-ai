import { expect, test } from "@playwright/test";
import { hasE2ECredentials, loginWithE2EUser } from "./helpers/auth";

test.describe("auth session routing", () => {
  test("oturumsuz kullanici ana rotada giris ekranina yonlenir", async ({ page }) => {
    await page.goto("/");

    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole("button", { name: /^Giriş Yap$/ })).toBeVisible();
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
