// Yenileme adımı (her taramadan önce, tek süreçte): `npm run session:refresh [-- --force]`.
// Test hesabı: `npm run session:refresh:test` (`--account test`); yenilemeden önce yerel kimlik denetimi yapılır.
// Çıkış kodu: 0 geçerli, 2 yeniden giriş gerekli (oturum yok/ölü), 3 geçici hata (ağ, kilit), 4 ortam/ayar hatası,
// 5 test hesabı kimlik denetimi geçmedi.

import { parseArgs } from "node:util";
import { describeRecord, ensureFreshSession, EXIT_CODES, liveAccount, LiveSessionError, RUN_MIN_REMAINING_MS } from "./session-store.ts";

const { values } = parseArgs({ options: { force: { type: "boolean", default: false }, account: { type: "string" } } });

try {
  const account = liveAccount(values.account ?? process.env.LIVE_ACCOUNT);
  const { record, refreshed } = await ensureFreshSession({
    force: values.force,
    minRemainingMs: RUN_MIN_REMAINING_MS,
    writeDerived: true,
    account,
  });
  console.log(describeRecord(record, refreshed, account));
} catch (error) {
  if (!(error instanceof LiveSessionError)) throw error;
  console.error(error.message);
  process.exitCode = EXIT_CODES[error.kind];
}
