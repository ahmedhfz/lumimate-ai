// Test hesabı (GERÇEK yazma): aynı anda eklenen öğün kalemlerinin sırası (migration
// 20261124100000_meal_entries_insert_order) ve kalemlerin arayüzden silinmesi / "Geri al" ile geri alınması.
// `npm run test:live:test-account -- meal-order.spec.ts`.
//
// Kalemler modelsiz yoldan eklenir: Beslenme → boş öğün satırının "+"sı → "Kayıtlı öğünler"deki seed öğünü ("Örnek
// kahvaltı tabağı", 4 kalem, tek `add_meal_entries` çağrısı). Model uçları test modunda kapalı kalır (allowAi yok),
// hiçbir istek sahtelenmez. Kayıtlı öğünün kalem sırası (yumurta, peynir, domates, ekmek) alfabetik değildir: ekran ada
// göre ya da rastgele kimlik sırasına göre dizseydi yakalanırdı.
//
// Doğruladıkları:
// 1. RPC cevabında kalemlerin created_at'i istek sırasıyla KESİN artar ve updated_at'e eşittir (migration canlıda).
// 2. Öğün satırı, öğün detayı ve get_nutrition_day ekleme sırasını gösterir; sayfa yenilenince de aynı kalır.
// 3. Silme "Geri al"ı kalemi aynı yerde bırakır (silme isteği gitmez); arayüzden silinen kalemler yenilemeden sonra yok.
// 4. Ekleme toast'ının "Geri al"ı eklenen bütün kalemleri siler.
// Yarıda kalan test eklediği kalemleri doğrulanmış test hesabı istemcisiyle siler (hesapta artık bırakılmaz).

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Page, Request, Response } from "@playwright/test";
import { expect, testAccountTest as test } from "../fixtures.ts";
import { repoRoot } from "../paths.ts";
import { openTestAccountClient } from "./client.ts";

const SHOTS = join(repoRoot(), ".claude", "arastirma", "test-hesabi");
mkdirSync(SHOTS, { recursive: true });

const SAVED_MEAL = "Örnek kahvaltı tabağı";
/** seed-data.ts > SEED_SAVED_MEAL kalem sırası. */
const SAVED_ORDER = ["Haşlanmış yumurta", "Beyaz peynir", "Domates", "Tam buğday ekmeği"];

type Slot = { meal: "dinner" | "snack"; label: string; add: string };
/** Hedef öğün: bugünün boş olanı (seed bugüne yalnız kahvaltı ve öğle yazar). */
const SLOTS: Slot[] = [
  { meal: "dinner", label: "Akşam", add: "Akşam yemeğine ekle" },
  { meal: "snack", label: "Ara öğün", add: "Ara öğüne ekle" },
];

type EntryRow = { id: string; name: string; meal: string; created_at: string; updated_at: string };

const rpcPath = (name: string) => (response: Response) =>
  new URL(response.url()).pathname.endsWith(`/rest/v1/rpc/${name}`) && response.request().method() === "POST";

/** "2026-11-25T09:12:33.123456+00:00" → mikrosaniye (JS Date milisaniyeye yuvarlar; sıra mikrosaniyede). */
function micros(iso: string): bigint {
  const match = iso.match(/^(.+?\d\d:\d\d:\d\d)(?:\.(\d{1,6})\d*)?(Z|[+-]\d\d:?\d\d)?$/);
  if (!match) throw new Error(`created_at okunamadı: ${iso}`);
  const ms = Date.parse(`${match[1]}${match[3] ?? "Z"}`);
  if (Number.isNaN(ms)) throw new Error(`created_at okunamadı: ${iso}`);
  return BigInt(ms) * BigInt(1000) + BigInt((match[2] ?? "").padEnd(6, "0"));
}

async function deleteLeftovers(ids: readonly string[]) {
  if (ids.length === 0) return;
  const { client } = await openTestAccountClient({ minRemainingMs: 5 * 60_000 });
  for (const id of ids) {
    const { error } = await client.rpc("delete_meal_entry", { p_entry_id: id });
    if (error && error.code !== "P0002") throw new Error(`Deneme kalemi temizlenemedi: ${error.message}`);
  }
  console.log(`[öğün-sırası] ${ids.length} artık kalem istemciyle silindi`);
}

async function openNutrition(page: Page) {
  // Önceki sayfanın geç gelen okuması (ör. silmeden sonraki yeniden okuma) yeni sayfanınki sanılmasın: önce boş sayfa.
  await page.goto("about:blank");
  const day = page.waitForResponse(rpcPath("get_nutrition_day"), { timeout: 30_000 });
  await page.goto("/dashboard/nutrition", { waitUntil: "domcontentloaded" });
  expect(new URL(page.url()).pathname, "Giriş ekranına düştü: test oturumu geçersiz").toBe("/dashboard/nutrition");
  const response = await day;
  expect(response.status()).toBeLessThan(400);
  const body = (await response.json()) as { date: string; entries: EntryRow[] };
  await expect(page.locator("#nutrition-title")).toBeVisible();
  await expect(page.getByRole("region", { name: "Öğünler" })).toBeVisible();
  return body;
}

/** Bugünün boş hedef öğünü (öğün satırı "+" düğmesi görünür). */
async function emptySlot(page: Page): Promise<Slot> {
  const meals = page.getByRole("region", { name: "Öğünler" });
  for (const slot of SLOTS) {
    if (await meals.getByRole("button", { name: slot.add, exact: true }).isVisible()) return slot;
  }
  throw new Error("Bugünün akşam ve ara öğünü dolu: önceki denemenin artığı olabilir, hesaba bakın (test-account:reset).");
}

/** Boş öğün satırından paneli açar, kayıtlı öğünü taslağa ekler ve kaydeder. Eklenen satırlar (RPC cevabı) döner. */
async function addSavedMeal(page: Page, slot: Slot) {
  await page.getByRole("region", { name: "Öğünler" }).getByRole("button", { name: slot.add, exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Öğün ekle" });
  await expect(sheet).toBeVisible();

  await sheet.getByRole("button", { name: new RegExp(`^${SAVED_MEAL}:`) }).click();
  // Taslak: dört kalem kayıtlı öğündeki sırayla.
  const removeButtons = sheet.getByRole("button", { name: / öğünden çıkar$/ });
  await expect(removeButtons).toHaveCount(SAVED_ORDER.length);
  const draftNames = (await removeButtons.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label") ?? ""))).map((label) =>
    label.replace(/ öğünden çıkar$/, ""),
  );
  expect(draftNames, "Taslak kayıtlı öğünün sırasında değil").toEqual(SAVED_ORDER);

  const added = page.waitForResponse(rpcPath("add_meal_entries"));
  await sheet.getByRole("button", { name: new RegExp(`^${slot.add} · `) }).click();
  const response = await added;
  expect(response.status(), "add_meal_entries reddedildi").toBeLessThan(400);
  expect(response.headers()["x-lumimate-write-shield"], "Ekleme sahte cevapla yutuldu (test modu değil)").toBeUndefined();

  const request = JSON.parse(response.request().postData() ?? "{}") as { p_items?: Array<{ name: string; meal: string }> };
  expect(request.p_items?.map((item) => item.name), "İstekteki kalem sırası").toEqual(SAVED_ORDER);
  expect(new Set(request.p_items?.map((item) => item.meal))).toEqual(new Set([slot.meal]));

  const rows = (await response.json()) as EntryRow[];
  expect(rows.map((row) => row.name), "RPC cevabının sırası").toEqual(SAVED_ORDER);
  return rows;
}

/** Migration kanıtı: created_at istek sırasıyla kesin artar ve updated_at'e eşittir. */
function expectStrictlyIncreasing(rows: readonly EntryRow[]) {
  const stamps = rows.map((row) => micros(row.created_at));
  for (let index = 1; index < stamps.length; index += 1) {
    expect(stamps[index] > stamps[index - 1], `created_at artmıyor: ${rows[index - 1].created_at} → ${rows[index].created_at}`).toBe(true);
  }
  for (const row of rows) expect(row.updated_at, "updated_at created_at'e eşit değil").toBe(row.created_at);
  const gaps = stamps.slice(1).map((stamp, index) => Number(stamp - stamps[index]));
  console.log(`[öğün-sırası] created_at aralıkları (µs): ${gaps.join(", ")}`);
}

function mealRow(page: Page, slot: Slot) {
  // Ad: "Akşam, 16:00, 4 kalem, 342 kcal. Ayrıntıları aç" (saat yoksa "Akşam, 4 kalem, …").
  return page.getByRole("region", { name: "Öğünler" }).getByRole("button", { name: new RegExp(`^${slot.label}, (\\d\\d:\\d\\d, )?\\d+ kalem, `) });
}

/** Öğün satırının özeti ve öğün detayındaki sıra. */
async function expectOrderOnPage(page: Page, slot: Slot, names: readonly string[]) {
  const row = mealRow(page, slot);
  await expect(row).toBeVisible();
  await expect(row).toContainText(names.join(", "));
  await expect(row).toHaveAttribute("aria-label", new RegExp(`, ${names.length} kalem, `));

  await row.click();
  const detail = page.getByRole("dialog", { name: `Öğün detayı: ${slot.label}` });
  await expect(detail).toBeVisible();
  const deletes = detail.getByRole("button", { name: / kalemini sil$/ });
  await expect(deletes).toHaveCount(names.length);
  const labels = await deletes.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label") ?? ""));
  expect(labels.map((label) => label.replace(/ kalemini sil$/, "")), "Öğün detayındaki sıra").toEqual([...names]);
  return detail;
}

async function closeSheet(page: Page) {
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

function toastWith(page: Page, text: string | RegExp) {
  return page.locator(".lm-toast[data-state='open']").filter({ hasText: text });
}

test.describe.configure({ mode: "serial" });

test("aynı anda eklenen öğün kalemleri ekleme sırasıyla görünür, yenilemede korunur ve arayüzden silinir", async ({ page, writeShield }) => {
  test.setTimeout(180_000);
  let pendingIds: string[] = [];
  const deleted = new Set<string>();
  page.on("response", (response) => {
    if (!rpcPath("delete_meal_entry")(response) || response.status() >= 400) return;
    const body = JSON.parse(response.request().postData() ?? "{}") as { p_entry_id?: string };
    if (body.p_entry_id) deleted.add(body.p_entry_id);
  });

  try {
    const before = await openNutrition(page);
    const slot = await emptySlot(page);
    console.log(`[öğün-sırası] gün ${before.date}, hedef öğün ${slot.meal}, günde ${before.entries.length} kalem vardı`);

    const rows = await addSavedMeal(page, slot);
    pendingIds = rows.map((row) => row.id);
    expectStrictlyIncreasing(rows);

    // Toast: "4 kalem akşam yemeğine eklendi" + "Geri al". Kapatılır (geri alma bu testte değil).
    const toast = toastWith(page, `${SAVED_ORDER.length} kalem`);
    await expect(toast).toBeVisible();
    await expect(toast.getByRole("button", { name: "Geri al" })).toBeVisible();
    await toast.getByRole("button", { name: "Bildirimi kapat" }).click();

    // Ekranda: öğün satırı ve detay ekleme sırasında.
    await expectOrderOnPage(page, slot, SAVED_ORDER);
    await page.screenshot({ path: join(SHOTS, "ogun-sirasi__1280__ekleme-sonrasi-detay.png"), scale: "css", animations: "disabled" });
    await closeSheet(page);

    // Yenileme: sunucu sırası ve ekran aynı.
    const after = await openNutrition(page);
    const serverOrder = after.entries.filter((entry) => pendingIds.includes(entry.id)).map((entry) => entry.name);
    expect(serverOrder, "get_nutrition_day sırası").toEqual(SAVED_ORDER);
    const detail = await expectOrderOnPage(page, slot, SAVED_ORDER);
    await page.screenshot({ path: join(SHOTS, "ogun-sirasi__1280__yenileme-sonrasi-detay.png"), scale: "css", animations: "disabled" });

    // Silme "Geri al": ikinci kalem silinir, geri alınır; silme isteği gitmez, kalem yerinde kalır.
    const deleteRequests: string[] = [];
    const onRequest = (request: Request) => {
      if (request.method() === "POST" && new URL(request.url()).pathname.endsWith("/rest/v1/rpc/delete_meal_entry")) deleteRequests.push(request.url());
    };
    page.on("request", onRequest);
    await detail.getByRole("button", { name: `${SAVED_ORDER[1]} kalemini sil`, exact: true }).click();
    const deleteToast = toastWith(page, `${SAVED_ORDER[1]} silindi`);
    await expect(deleteToast).toBeVisible();
    await expect(detail.getByRole("button", { name: / kalemini sil$/ })).toHaveCount(SAVED_ORDER.length - 1);
    await deleteToast.getByRole("button", { name: "Geri al" }).click();
    await expect(detail.getByRole("button", { name: / kalemini sil$/ })).toHaveCount(SAVED_ORDER.length);
    const restored = await detail
      .getByRole("button", { name: / kalemini sil$/ })
      .evaluateAll((nodes) => nodes.map((node) => (node.getAttribute("aria-label") ?? "").replace(/ kalemini sil$/, "")));
    expect(restored, "Silme geri alındıktan sonra sıra").toEqual(SAVED_ORDER);
    await page.waitForTimeout(1_500);
    expect(deleteRequests, "Geri alınan silme yine de gönderildi").toEqual([]);
    page.off("request", onRequest);

    // Arayüzden sil: her yeni silme toast'ı öncekini kapatır ve onun silmesini yazar; sonuncusu "Bildirimi kapat"la.
    for (const name of SAVED_ORDER) {
      await detail.getByRole("button", { name: `${name} kalemini sil`, exact: true }).click();
      await expect(toastWith(page, `${name} silindi`)).toBeVisible();
    }
    await toastWith(page, `${SAVED_ORDER.at(-1)} silindi`).getByRole("button", { name: "Bildirimi kapat" }).click();
    await expect.poll(() => pendingIds.filter((id) => deleted.has(id)).length, { timeout: 20_000, message: "Silmeler yazılmadı" }).toBe(SAVED_ORDER.length);
    pendingIds = pendingIds.filter((id) => !deleted.has(id));
    await closeSheet(page);

    // Yenileme: kalemler yok, öğün satırı yine boş.
    const final = await openNutrition(page);
    expect(final.entries.filter((entry) => rows.some((row) => row.id === entry.id))).toEqual([]);
    expect(final.entries.length, "Günün kalem sayısı denemeden önceki gibi değil").toBe(before.entries.length);
    await expect(page.getByRole("region", { name: "Öğünler" }).getByRole("button", { name: slot.add, exact: true })).toBeVisible();

    expect(writeShield.violations).toEqual([]);
    const summary = writeShield.passed.map((entry) => entry.rpc ?? entry.table ?? entry.path);
    console.log(`[öğün-sırası] ${summary.length} yazma geçti: ${summary.join(", ")}; ${writeShield.blocked.length} yutuldu`);
  } finally {
    await deleteLeftovers(pendingIds.filter((id) => !deleted.has(id)));
  }
});

test("ekleme toast'ının \"Geri al\"ı eklenen bütün kalemleri siler", async ({ page, writeShield }) => {
  test.setTimeout(120_000);
  let pendingIds: string[] = [];
  const deleted = new Set<string>();
  page.on("response", (response) => {
    if (!rpcPath("delete_meal_entry")(response) || response.status() >= 400) return;
    const body = JSON.parse(response.request().postData() ?? "{}") as { p_entry_id?: string };
    if (body.p_entry_id) deleted.add(body.p_entry_id);
  });

  try {
    const before = await openNutrition(page);
    const slot = await emptySlot(page);
    const rows = await addSavedMeal(page, slot);
    pendingIds = rows.map((row) => row.id);
    expectStrictlyIncreasing(rows);
    await expect(mealRow(page, slot)).toContainText(SAVED_ORDER.join(", "));

    const toast = toastWith(page, `${SAVED_ORDER.length} kalem`);
    await expect(toast).toBeVisible();
    await page.screenshot({ path: join(SHOTS, "ogun-sirasi__1280__ekleme-toast.png"), scale: "css", animations: "disabled" });
    await toast.getByRole("button", { name: "Geri al" }).click();

    await expect.poll(() => pendingIds.filter((id) => deleted.has(id)).length, { timeout: 20_000, message: "Geri al silmeleri yazılmadı" }).toBe(SAVED_ORDER.length);
    pendingIds = pendingIds.filter((id) => !deleted.has(id));
    await expect(page.getByRole("region", { name: "Öğünler" }).getByRole("button", { name: slot.add, exact: true })).toBeVisible();

    const final = await openNutrition(page);
    expect(final.entries.filter((entry) => rows.some((row) => row.id === entry.id))).toEqual([]);
    expect(final.entries.length).toBe(before.entries.length);
    await expect(page.getByRole("region", { name: "Öğünler" }).getByRole("button", { name: slot.add, exact: true })).toBeVisible();

    expect(writeShield.violations).toEqual([]);
    const summary = writeShield.passed.map((entry) => entry.rpc ?? entry.table ?? entry.path);
    console.log(`[öğün-geri-al] ${summary.length} yazma geçti: ${summary.join(", ")}; ${writeShield.blocked.length} yutuldu`);
  } finally {
    await deleteLeftovers(pendingIds.filter((id) => !deleted.has(id)));
  }
});
