// Tarama başlamadan, worker'lar açılmadan TEK süreçte çalışır: kayıtlı oturumu geçerli kılar (gerekirse yeniler) ve
// yeni token'ları dosyaya geri yazar. Oturum yoksa ya da ölmüşse tarama hiç başlamaz.
//
// Yazma kalkanı logu koşu başınadır: burada üretilen `LIVE_RUN_ID` worker'lara ortam değişkeniyle geçer ve log
// test-results/live/write-shield-<koşu>.jsonl olur. Hiçbir log silinmez; paralel koşular birbirini ezmez.
// `WRITE_SHIELD_LOG` verilmişse o dosyaya eklenir.

import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { describeRecord, ensureFreshSession, RUN_MIN_REMAINING_MS } from "./session-store.ts";
import { newLiveRunId, writeShieldLogPath } from "./write-shield.ts";

export default async function globalSetup() {
  const { record, refreshed } = await ensureFreshSession({ minRemainingMs: RUN_MIN_REMAINING_MS, writeDerived: true });
  console.log(`[live] ${describeRecord(record, refreshed)}`);

  process.env.LIVE_RUN_ID ||= newLiveRunId();
  const log = writeShieldLogPath();
  mkdirSync(dirname(log), { recursive: true });
  appendFileSync(log, "");
  console.log(`[live] koşu ${process.env.LIVE_RUN_ID}, yazma kalkanı logu: ${log}`);
}
