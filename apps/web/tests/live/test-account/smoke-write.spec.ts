// Test hesabı duman testi (GERÇEK yazma): Bugün'de görev ekle → listede gör → aç ve sil (arşivle).
// `npm run session:smoke:test`. Ön koşul: örnek veri bir kez yazılmış olmalı (`npm run test-account:seed`; onboarding
// tamamlanmamış hesapta tanışma katmanı ekranı kapatır).
//
// Doğruladıkları: yazmalar gerçekten geçiyor (kalkan `passed` kaydı + 2xx cevap), kimlik denetimi hiçbir yazmayı
// kesmedi (fixture ayrıca denetler), görev ekranda görünüyor ve silince kayboluyor. UI adımı yarıda kalırsa görev,
// doğrulanmış test hesabı istemcisiyle arşivlenir (hesapta artık bırakılmaz).

import { randomBytes } from "node:crypto";
import { expect, testAccountTest as test } from "../fixtures.ts";
import { openTestAccountClient } from "./client.ts";

/** Hızlı ekleme ayrıştırıcısı rakamı tarih/saat sanmasın: yalnız harf. */
function letters(count: number) {
  const alphabet = "abcdefghijklmnoprstuvyz";
  return Array.from(randomBytes(count), (byte) => alphabet[byte % alphabet.length]).join("");
}

const CREATE_RPC = /\/rest\/v1\/rpc\/create_task_with_(id|label)$/;
const ARCHIVE_RPC = /\/rest\/v1\/rpc\/archive_task_with_progress$/;

async function archiveLeftover(taskId: string) {
  const { client } = await openTestAccountClient({ minRemainingMs: 5 * 60_000 });
  const { data } = await client.from("tasks").select("status").eq("id", taskId).maybeSingle();
  if (data && data.status !== "archived") {
    const { error } = await client.rpc("archive_task_with_progress", { p_task_id: taskId });
    if (error) throw new Error(`Duman görevi temizlenemedi: ${error.message}`);
  }
}

test("test hesabıyla görev eklenir, görünür ve silinir", async ({ page, writeShield }) => {
  const title = `Ajan duman görevi ${letters(6)}`;
  let taskId: string | null = null;
  let archived = false;

  try {
    const tasksRead = page.waitForResponse((response) => response.url().includes("/rest/v1/rpc/list_tasks_in_date_range"), { timeout: 30_000 });
    await page.goto("/dashboard/today", { waitUntil: "domcontentloaded" });
    expect(new URL(page.url()).pathname, "Giriş ekranına düştü: test oturumu geçersiz (npm run session:login:test)").toBe("/dashboard/today");
    expect((await tasksRead).status()).toBeLessThan(400);

    // Ekle: başlıktaki "Görev ekle" → panel → ad → "Ekle".
    await page.getByRole("button", { name: "Görev ekle", exact: true }).filter({ visible: true }).first().click();
    const dialog = page.getByRole("dialog").filter({ visible: true }).last();
    await expect(dialog).toBeVisible();
    // Ad alanı tek satırda input, uzun adda textarea olur; ikisinin de yer tutucusu aynı.
    await dialog.getByPlaceholder("Örn. Yarın 9'da dişçi").fill(title);

    const created = page.waitForResponse((response) => CREATE_RPC.test(new URL(response.url()).pathname) && response.request().method() === "POST");
    await dialog.getByRole("button", { name: "Ekle", exact: true }).click();
    const createResponse = await created;
    expect(createResponse.status(), "Görev ekleme RPC'si reddedildi").toBeLessThan(400);
    expect(createResponse.headers()["x-lumimate-write-shield"], "Ekleme sahte cevapla yutuldu (test modu değil)").toBeUndefined();

    const body = JSON.parse(createResponse.request().postData() ?? "{}") as { p_task_id?: string };
    const returned: unknown = await createResponse.json();
    taskId = typeof body.p_task_id === "string" ? body.p_task_id : typeof returned === "string" ? returned : null;
    expect(taskId, "Yeni görevin kimliği alınamadı").toMatch(/^[0-9a-f-]{36}$/);
    expect(writeShield.passed.some((entry) => entry.rpc && /^create_task_with_(id|label)$/.test(entry.rpc))).toBe(true);

    const row = page.locator("main").getByText(title, { exact: true }).first();
    await expect(row).toBeVisible();

    // Sil: görevi aç → "Sil" (uygulamada silme arşivlemedir).
    await row.click();
    const detail = page.getByRole("dialog").filter({ visible: true }).last();
    const archive = page.waitForResponse((response) => ARCHIVE_RPC.test(new URL(response.url()).pathname) && response.request().method() === "POST");
    await detail.getByRole("button", { name: "Sil", exact: true }).click();
    const archiveResponse = await archive;
    expect(archiveResponse.status(), "Görev silme RPC'si reddedildi").toBeLessThan(400);
    archived = true;

    await expect(page.locator("main").getByText(title, { exact: true })).toHaveCount(0);
    expect(writeShield.passed.some((entry) => entry.rpc === "archive_task_with_progress")).toBe(true);
    expect(writeShield.violations).toEqual([]);

    const summary = writeShield.passed.map((entry) => `${entry.method} ${entry.rpc ?? entry.table ?? entry.path}`);
    console.log(`[test-hesabı] ${summary.length} yazma geçti: ${summary.join(", ")}; ${writeShield.blocked.length} yutuldu`);
  } finally {
    if (taskId && !archived) await archiveLeftover(taskId);
  }
});
