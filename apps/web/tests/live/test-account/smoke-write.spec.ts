// Test hesabı duman testi (GERÇEK yazma): Bugün'de görev ekle → Plan'da görevin gününde gör → aç ve sil (arşivle).
// `npm run session:smoke:test`. Ön koşul: örnek veri bir kez yazılmış olmalı (`npm run test-account:seed`; onboarding
// tamamlanmamış hesapta tanışma katmanı ekranı kapatır).
//
// Saatten bağımsızdır. Görev Bugün'ün "Görev ekle" panelinden panelin varsayılan saatiyle eklenir (bugün için şu andan
// sonraki ilk yarım saat, en geç 23:30–23:45; components/tasks/task-visuals.ts > defaultTaskTimes). Bugün ekranı görevi
// saatine göre gösterir: "Sıradaki", "Sonra" (ilk üç) ya da yalnız "Kaçırılanlar · N" hapı; akşam "Günü kapat" girişi
// varken hap da gizlenir. 23:45'ten sonra eklenen görev daha eklenirken kaçırılmış sayılır ve Bugün'de adıyla görünmez.
// Bu yüzden görünürlük ve silme, seçili günün BÜTÜN görevlerini saatten bağımsız listeleyen Plan ajandasında doğrulanır.
// Plan görevin kendi tarihiyle açılır (`?date=`, eklemenin `p_due_date`'i): gece yarısı araya girse de aynı gün gelir.
//
// Doğruladıkları: yazmalar gerçekten geçiyor (kalkan `passed` kaydı + 2xx cevap), kimlik denetimi hiçbir yazmayı
// kesmedi (fixture ayrıca denetler), görev sunucuya yazıldı (Plan tam sayfa açılınca uygulamanın kendi okumasının
// cevabında var, ajandada görünüyor) ve silindi (ajandadan kalkıyor; Plan yeniden açılınca okumanın cevabında yok).
// Okumanın cevabına bakılır çünkü sayfa açılırken cihazdaki önbellek listesi ağdan önce gösterilebilir. UI adımı yarıda
// kalırsa görev, doğrulanmış test hesabı istemcisiyle arşivlenir (hesapta artık bırakılmaz).

import { randomBytes } from "node:crypto";
import type { Page, Response } from "@playwright/test";
import { expect, testAccountTest as test } from "../fixtures.ts";
import { openTestAccountClient } from "./client.ts";

/** Hızlı ekleme ayrıştırıcısı rakamı tarih/saat sanmasın: yalnız harf. */
function letters(count: number) {
  const alphabet = "abcdefghijklmnoprstuvyz";
  return Array.from(randomBytes(count), (byte) => alphabet[byte % alphabet.length]).join("");
}

const TITLE_PREFIX = "Ajan duman görevi";
const LOGIN_MESSAGE = "Giriş ekranına düştü: test oturumu geçersiz (npm run session:login:test)";

const CREATE_RPC = /\/rest\/v1\/rpc\/create_task_with_(id|label)$/;
const ARCHIVE_RPC = /\/rest\/v1\/rpc\/archive_task_with_progress$/;
const LIST_RPC = /\/rest\/v1\/rpc\/list_tasks_in_date_range$/;
/** Uygulamanın görev okumasının sayfa boyu (lib/features/tasks/services/client.ts > PAGE_SIZE). */
const LIST_PAGE_SIZE = 500;

const rpcPath = (response: Response) => new URL(response.url()).pathname;

async function archiveLeftover(taskId: string) {
  const { client } = await openTestAccountClient({ minRemainingMs: 5 * 60_000 });
  const { data } = await client.from("tasks").select("status").eq("id", taskId).maybeSingle();
  if (data && data.status !== "archived") {
    const { error } = await client.rpc("archive_task_with_progress", { p_task_id: taskId });
    if (error) throw new Error(`Duman görevi temizlenemedi: ${error.message}`);
  }
}

/** Uygulamanın `dueDate` gününü kapsayan ilk sayfa görev okuması (sunucunun cevabı). */
function waitForDayRead(page: Page, dueDate: string) {
  return page.waitForResponse(
    (response) => {
      if (!LIST_RPC.test(rpcPath(response)) || response.request().method() !== "POST") return false;
      const body = JSON.parse(response.request().postData() ?? "{}") as { p_from?: unknown; p_to?: unknown; p_cursor_id?: unknown };
      return (
        !body.p_cursor_id &&
        typeof body.p_from === "string" &&
        typeof body.p_to === "string" &&
        body.p_from <= dueDate &&
        dueDate <= body.p_to
      );
    },
    { timeout: 30_000 },
  );
}

type ListedRow = { id?: unknown; title?: unknown };

/** Okumanın satırları. Tek sayfa şart: tam sayfada görevin yokluğu kanıtlanamaz. */
async function listedRows(response: Response) {
  expect(response.status(), "Görev okuması reddedildi").toBeLessThan(400);
  const rows = (await response.json()) as ListedRow[];
  expect(Array.isArray(rows), "Görev okumasının cevabı liste değil").toBe(true);
  expect(rows.length, "Görev okuması tek sayfaya sığmadı").toBeLessThan(LIST_PAGE_SIZE);
  return rows;
}

/**
 * Plan'ı görevin gününde tam sayfa açar; sunucunun o günü kapsayan okumasını ve günün ajandasını döner. Ajanda seçili
 * günün bütün görevlerini saatten ve kaçırılma durumundan bağımsız listeler (PlanAgenda); hafta panosu da aynı adları
 * taşıdığı için arama ajandayla ("Bu güne görev ekle" düğmeli bölge) sınırlanır.
 */
async function openPlanDay(page: Page, dueDate: string) {
  // Okuma beklemesi gezinme yeni belgeye geçince (commit) kurulur: önceki sayfanın geç dönen okuması (gövdesi artık
  // alınamaz) yakalanmaz; yeni sayfanın okuması uygulama kodu yüklenmeden başlamaz.
  await page.goto(`/dashboard/plan?date=${dueDate}`, { waitUntil: "commit" });
  const read = waitForDayRead(page, dueDate);
  await page.waitForLoadState("domcontentloaded");
  expect(new URL(page.url()).pathname, LOGIN_MESSAGE).toBe("/dashboard/plan");
  const rows = await listedRows(await read);

  const agenda = page
    .locator("main")
    .getByRole("region")
    .filter({ has: page.getByRole("button", { name: "Bu güne görev ekle", exact: true }) });
  await expect(agenda).toBeVisible();
  await expect(agenda).not.toHaveAttribute("aria-busy", "true");
  return { agenda, rows };
}

test("test hesabıyla görev eklenir, görünür ve silinir", async ({ page, writeShield }) => {
  const title = `${TITLE_PREFIX} ${letters(6)}`;
  let taskId: string | null = null;
  let archived = false;

  try {
    const tasksRead = page.waitForResponse((response) => LIST_RPC.test(rpcPath(response)), { timeout: 30_000 });
    await page.goto("/dashboard/today", { waitUntil: "domcontentloaded" });
    expect(new URL(page.url()).pathname, LOGIN_MESSAGE).toBe("/dashboard/today");
    expect((await tasksRead).status()).toBeLessThan(400);

    // Ekle (Bugün): başlıktaki "Görev ekle" → panel → ad → "Ekle". Tarih ve saat panelin varsayılanı.
    await page.getByRole("button", { name: "Görev ekle", exact: true }).filter({ visible: true }).first().click();
    const dialog = page.getByRole("dialog").filter({ visible: true }).last();
    await expect(dialog).toBeVisible();
    // Ad alanı tek satırda input, uzun adda textarea olur; ikisinin de yer tutucusu aynı.
    await dialog.getByPlaceholder("Örn. Yarın 9'da dişçi").fill(title);

    let createAnswered = false;
    const created = page.waitForResponse((response) => {
      const match = CREATE_RPC.test(rpcPath(response)) && response.request().method() === "POST";
      if (match) createAnswered = true;
      return match;
    });
    // Ekleme cihazdaki yazma kuyruğundan gider; kuyruk boşalınca uygulama listeyi yeniden okur. Bu okuma beklenmeden
    // sayfadan çıkılırsa kayıt cihazda kalıp Plan açılışında yeniden gönderilebilir (aynı kimlik: zararsız ama gereksiz).
    const reread = page.waitForResponse((response) => createAnswered && LIST_RPC.test(rpcPath(response)), { timeout: 30_000 });
    await dialog.getByRole("button", { name: "Ekle", exact: true }).click();
    const createResponse = await created;
    expect(createResponse.status(), "Görev ekleme RPC'si reddedildi").toBeLessThan(400);
    expect(createResponse.headers()["x-lumimate-write-shield"], "Ekleme sahte cevapla yutuldu (test modu değil)").toBeUndefined();

    const body = JSON.parse(createResponse.request().postData() ?? "{}") as { p_task_id?: unknown; p_due_date?: unknown };
    const returned: unknown = await createResponse.json();
    taskId = typeof body.p_task_id === "string" ? body.p_task_id : typeof returned === "string" ? returned : null;
    const id = taskId ?? "";
    expect(id, "Yeni görevin kimliği alınamadı").toMatch(/^[0-9a-f-]{36}$/);
    const dueDate = typeof body.p_due_date === "string" ? body.p_due_date : "";
    expect(dueDate, "Yeni görevin tarihi alınamadı").toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(writeShield.passed.some((entry) => entry.rpc && /^create_task_with_(id|label)$/.test(entry.rpc))).toBe(true);
    await expect(dialog, "Ekleme paneli kapanmadı").toBeHidden();
    expect((await reread).status(), "Ekleme sonrası yeniden okuma reddedildi").toBeLessThan(400);

    // Gör (Plan, görevin günü): sunucunun okumasında ve ajandada.
    const planned = await openPlanDay(page, dueDate);
    expect(planned.rows.some((row) => row.id === id), "Eklenen görev sunucunun okumasında yok").toBe(true);
    const row = planned.agenda.getByText(title, { exact: true });
    await expect(row).toBeVisible();

    // Sil: görevi aç → "Sil" (uygulamada silme arşivlemedir).
    await row.click();
    const detail = page.getByRole("dialog").filter({ visible: true }).last();
    const archive = page.waitForResponse((response) => ARCHIVE_RPC.test(rpcPath(response)) && response.request().method() === "POST");
    await detail.getByRole("button", { name: "Sil", exact: true }).click();
    const archiveResponse = await archive;
    expect(archiveResponse.status(), "Görev silme RPC'si reddedildi").toBeLessThan(400);
    archived = true;
    await expect(planned.agenda.getByText(title, { exact: true })).toHaveCount(0);

    // Silindiği sunucudan da okunur: Plan aynı günde yeniden açılır.
    const reopened = await openPlanDay(page, dueDate);
    expect(reopened.rows.some((row) => row.id === id), "Silinen görev sunucunun okumasında hâlâ var").toBe(false);
    await expect(reopened.agenda.getByText(title, { exact: true })).toHaveCount(0);

    expect(writeShield.passed.some((entry) => entry.rpc === "archive_task_with_progress")).toBe(true);
    expect(writeShield.violations).toEqual([]);

    // Okunan aralıkta (görevin ayı) başka koşulardan kalmış duman görevi: yalnız bilgi.
    const leftovers = reopened.rows.filter((entry) => typeof entry.title === "string" && entry.title.startsWith(TITLE_PREFIX)).length;
    const summary = writeShield.passed.map((entry) => `${entry.method} ${entry.rpc ?? entry.table ?? entry.path}`);
    console.log(
      `[test-hesabı] görev ${dueDate} gününe eklendi ve silindi; ${summary.length} yazma geçti: ${summary.join(", ")}; ` +
        `${writeShield.blocked.length} yutuldu; okunan aralıkta kalan duman görevi: ${leftovers}`,
    );
  } finally {
    if (taskId && !archived) await archiveLeftover(taskId);
  }
});
