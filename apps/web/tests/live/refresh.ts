// Yenileme adımı (her taramadan önce, tek süreçte): `npm run session:refresh [-- --force]`.
// Çıkış kodu: 0 geçerli, 2 yeniden giriş gerekli (oturum yok/ölü), 3 geçici hata (ağ, kilit), 4 ortam/ayar hatası.

import { parseArgs } from "node:util";
import { describeRecord, ensureFreshSession, LiveSessionError, RUN_MIN_REMAINING_MS } from "./session-store.ts";

const { values } = parseArgs({ options: { force: { type: "boolean", default: false } } });

try {
  const { record, refreshed } = await ensureFreshSession({
    force: values.force,
    minRemainingMs: RUN_MIN_REMAINING_MS,
    writeDerived: true,
  });
  console.log(describeRecord(record, refreshed));
} catch (error) {
  if (!(error instanceof LiveSessionError)) throw error;
  console.error(error.message);
  process.exitCode = { missing: 2, dead: 2, transient: 3, config: 4 }[error.kind];
}
