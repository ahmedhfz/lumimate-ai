import { expect, test, type Page } from "@playwright/test";
import { hasE2ECredentials, loginWithE2EUser } from "./helpers/auth";

// Beslenme E2E: oturumsuz erişim ve "Öğün ekle" akışı. AI ayrıştırma cevabı sahtedir (gerçek AI çağrısı ve kota yok);
// arama gerçek route'tan gelir. Supabase'e giden her yazma (get_/list_ dışındaki RPC'ler ve tablo yazmaları) tarayıcıda
// yakalanır ve sahte başarıyla cevaplanır: hosted ortamda koşsa da veritabanına kayıt düşmez.

test("unauthenticated nutrition routes return 401", async ({ request }) => {
  const parse = await request.post("/api/nutrition/parse", { data: { kind: "meal", text: "2 yumurta" } });
  const search = await request.get("/api/nutrition/search?q=pilav");
  const barcode = await request.get("/api/nutrition/barcode?code=8690000000001");

  expect(parse.status()).toBe(401);
  expect(search.status()).toBe(401);
  expect(barcode.status()).toBe(401);
});

type CapturedWrite = { rpc: string | null; body: unknown };

async function shieldSupabaseWrites(page: Page) {
  const writes: CapturedWrite[] = [];
  await page.context().route(/\/rest\/v1\//, async (route) => {
    const request = route.request();
    const rpc = new URL(request.url()).pathname.match(/\/rest\/v1\/rpc\/([a-z_]+)/)?.[1] ?? null;
    const isWrite = rpc ? !/^(get|list)_/.test(rpc) : request.method() !== "GET" && request.method() !== "HEAD";
    if (!isWrite) return route.continue();
    writes.push({ rpc, body: request.postDataJSON() });
    return route.fulfill({ status: 200, json: rpc === "add_meal_entries" ? [] : {} });
  });
  return writes;
}

const parsedItem = (overrides: Record<string, unknown>) => ({
  meal: "lunch",
  quantity: 1,
  unit: "adet",
  grams: 100,
  kcal: 155,
  protein_g: 12.6,
  carbs_g: 1.1,
  fat_g: 10.6,
  confidence: 0.9,
  library_food_id: null,
  usda_query: null,
  value_source: "estimate",
  reference: null,
  alternatives: [],
  ...overrides,
});

test("öğün ekle: arama ve ayrıştırma aynı taslakta birleşir, kalemler kendi öğünlerine kaydedilir", async ({ page }) => {
  test.skip(!hasE2ECredentials, "E2E_USER_EMAIL ve E2E_USER_PASSWORD olmadan authenticated E2E testleri skip edilir.");
  const writes = await shieldSupabaseWrites(page);
  let parseBody: unknown = null;
  // Cevap test bırakana kadar bekler: Lumi düşünürken görünen durum zamanlamadan bağımsız doğrulanır.
  let releaseParse = () => {};
  const parseGate = new Promise<void>((resolve) => {
    releaseParse = resolve;
  });
  await page.route("**/api/nutrition/parse", async (route) => {
    parseBody = route.request().postDataJSON();
    await parseGate;
    return route.fulfill({
      json: {
        kind: "meal",
        notes: null,
        items: [
          parsedItem({ meal: "breakfast", name: "Haşlanmış yumurta", quantity: 2, grams: 100 }),
          parsedItem({ meal: "lunch", name: "Lahmacun", grams: 180, kcal: 380, protein_g: 15, carbs_g: 50, fat_g: 13 }),
        ],
      },
    });
  });

  await loginWithE2EUser(page);
  await page.goto("/dashboard/nutrition");
  const openButton = page.getByRole("button", { name: "Yazarak ekle" });
  const hasProfile = await openButton.waitFor({ state: "visible", timeout: 20_000 }).then(
    () => true,
    () => false,
  );
  test.skip(!hasProfile, "E2E hesabında beslenme profili yok.");
  await openButton.click();

  const sheet = page.getByRole("dialog", { name: "Öğün ekle" });
  const box = sheet.getByPlaceholder("Ne yedin? Yaz ya da ara");

  // Arama (gerçek route): genel besinden 100 g eklenir, gram düzeltilir.
  await box.fill("pirinç");
  const reference = sheet.getByRole("region", { name: "Genel besinler" });
  await expect(reference).toBeVisible({ timeout: 20_000 });
  await reference.getByRole("button").first().click();
  await sheet.getByRole("button", { name: "Gözden geçir" }).click();
  await sheet.getByLabel(/miktarı \(g\)/).first().fill("80");

  // Ayrıştırma (sahte cevap): karışık öğünlü cümle, öğün elle seçilmedi.
  await box.fill("sabah 2 yumurta, öğlen lahmacun");
  await sheet.getByRole("button", { name: /Lumi ile ayrıştır/ }).click();
  // Lumi düşünürken: tek seferlik durum duyurusu, odak "Vazgeç"te, ayrıştırılan metin kutuda salt okunur görünür kalır.
  await expect(sheet.getByRole("status").filter({ hasText: "Lumi düşünüyor…" })).toHaveCount(1);
  await expect(sheet.getByRole("button", { name: "Vazgeç", exact: true })).toBeFocused();
  await expect(box).toHaveValue("sabah 2 yumurta, öğlen lahmacun");
  await expect(box).toHaveAttribute("readonly", "");
  releaseParse();
  await expect(sheet.getByText("Lahmacun", { exact: true })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Vazgeç", exact: true })).toHaveCount(0);
  await expect(box).toHaveValue("");
  // AI bağlamı seçili günün kayıtlarından okunsun diye istek seçili günü taşır (varsayılan bugün).
  expect(parseBody).toMatchObject({ kind: "meal", text: "sabah 2 yumurta, öğlen lahmacun", day: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });

  const confirm = sheet.getByRole("button", { name: /^Öğünlerine ekle · / });
  await expect(confirm).toBeVisible();
  await confirm.click();
  await expect(sheet).toBeHidden({ timeout: 15_000 });

  const saved = writes.find((write) => write.rpc === "add_meal_entries")?.body as {
    p_items: { name: string; meal: string; grams: number | null; source: string }[];
    p_raw_input: string | null;
  };
  expect(saved.p_items).toHaveLength(3);
  expect(saved.p_items[0]).toMatchObject({ grams: 80, source: "manual" });
  expect(saved.p_items.find((item) => item.name === "Haşlanmış yumurta")).toMatchObject({ meal: "breakfast", source: "ai" });
  expect(saved.p_items.find((item) => item.name === "Lahmacun")).toMatchObject({ meal: "lunch", source: "ai" });
  expect(saved.p_raw_input).toBe("sabah 2 yumurta, öğlen lahmacun");
});

test("öğün ekle: Lumi'nin öğünü çipte ve düğmede aynı, mükerrer kalem birleşir, taslak yenilemede korunur", async ({ page }) => {
  test.skip(!hasE2ECredentials, "E2E_USER_EMAIL ve E2E_USER_PASSWORD olmadan authenticated E2E testleri skip edilir.");
  const writes = await shieldSupabaseWrites(page);
  const rice = { id: "e2e-rice", name: "Pirinç, beyaz, haşlanmış", per100: { kcal: 130, protein_g: 2.7, carbs_g: 28.2, fat_g: 0.3 } };
  const riceItem = (grams: number) =>
    parsedItem({ meal: "lunch", name: "Pirinç pilavı", quantity: grams, unit: "g", grams, kcal: Math.round(grams * 1.3), value_source: "reference", reference: rice });
  await page.route("**/api/nutrition/parse", (route) => route.fulfill({ json: { kind: "meal", notes: null, items: [riceItem(100), riceItem(50)] } }));

  await loginWithE2EUser(page);
  await page.goto("/dashboard/nutrition");
  const openButton = page.getByRole("button", { name: "Yazarak ekle" });
  const hasProfile = await openButton.waitFor({ state: "visible", timeout: 20_000 }).then(
    () => true,
    () => false,
  );
  test.skip(!hasProfile, "E2E hesabında beslenme profili yok.");
  await openButton.click();

  const sheet = page.getByRole("dialog", { name: "Öğün ekle" });
  await sheet.getByPlaceholder("Ne yedin? Yaz ya da ara").fill("öğlen 100 g pilav, sonra 50 g daha");
  await sheet.getByRole("button", { name: /Lumi ile ayrıştır/ }).click();

  // Öğün elle seçilmedi: Lumi'nin öğünü (öğle) çipte işaretli ve seçili, düğme aynı öğünü söyler.
  await expect(sheet.getByRole("group", { name: "Öğün" }).getByRole("button", { name: "Öğle, Lumi seçti" })).toHaveAttribute("aria-pressed", "true");
  await expect(sheet.getByRole("button", { name: /^Öğle yemeğine ekle · / })).toBeVisible();

  // Aynı referans iki kez: uyarı ve "Birleştir" (gramlar toplanır).
  await expect(sheet.getByText("Taslakta zaten var", { exact: true })).toBeVisible();
  await sheet.getByRole("button", { name: "Pirinç pilavı kalemlerini birleştir" }).click();
  await expect(sheet.getByText("Taslakta zaten var", { exact: true })).toHaveCount(0);
  await expect(sheet.getByLabel(/^Pirinç pilavı miktarı/)).toHaveValue("150");

  // Yenilemede taslak (öğün seçimiyle) sessionStorage'dan geri gelir.
  await page.reload();
  await page.getByRole("button", { name: "Yazarak ekle" }).click();
  await expect(sheet.getByText("1 kalem", { exact: true })).toBeVisible({ timeout: 20_000 });
  await sheet.getByRole("button", { name: /^Öğle yemeğine ekle · / }).click();
  await expect(sheet).toBeHidden({ timeout: 15_000 });

  const saved = writes.find((write) => write.rpc === "add_meal_entries")?.body as { p_items: { meal: string; grams: number | null }[] };
  expect(saved.p_items).toEqual([expect.objectContaining({ meal: "lunch", grams: 150 })]);
  expect(await page.evaluate(() => Object.keys(sessionStorage).filter((key) => key.startsWith("lumimate:meal-draft:")))).toEqual([]);
});
