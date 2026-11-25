// Test hesabı koşusunun kapısı (playwright.test-account.config.ts). Worker'lar açılmadan, TEK süreçte:
//   1. test hesabının oturumu test klasöründen okunur; yerel kimlik denetiminden (sabitle aynı, gerçek hesap değil)
//      geçmeden yenilenmez (session-store.ts > ensureFreshSession);
//   2. gerekirse kilitli tek yenileme;
//   3. assertTestAccount: (a) kaynak, (b) sabit, (c) gerçek hesap değil, (d) sunucu işareti.
// Biri geçmezse koşu hiç başlamaz. Worker'lar aynı denetimi kendileri de yapar (fixtures.ts > testAccountTest).

import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { describeRecord, ensureFreshSession, RUN_MIN_REMAINING_MS } from "../session-store.ts";
import { newLiveRunId, testWritesLogPath } from "../write-shield.ts";
import { assertTestAccount } from "./identity.ts";

export default async function globalSetup() {
  const { record, refreshed } = await ensureFreshSession({ account: "test", minRemainingMs: RUN_MIN_REMAINING_MS, writeDerived: true });
  console.log(`[test-hesabı] ${describeRecord(record, refreshed, "test")}`);

  await assertTestAccount(record);
  console.log("[test-hesabı] kimlik doğrulandı: sabitlenen test hesabı, gerçek hesap değil, sunucu işareti var. Yazmalar GERÇEKTEN yapılır.");

  process.env.LIVE_RUN_ID ||= newLiveRunId();
  const log = testWritesLogPath();
  mkdirSync(dirname(log), { recursive: true });
  appendFileSync(log, "");
  console.log(`[test-hesabı] koşu ${process.env.LIVE_RUN_ID}, test yazma logu: ${log}`);
}
