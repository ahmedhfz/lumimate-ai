import { OUTBOX_STORE, idbDelete, idbDeleteWhere, idbGetAllByUser, idbPut } from "@/lib/offline/idb";
import type { OutboxRecord, OutboxStorage } from "@/lib/offline/outbox";

// Kuyruğun IndexedDB deposu: kayıtlar kullanıcı kimliğiyle saklanır ve yalnız o kullanıcının oturumunda yüklenir.

export const indexedDbOutboxStorage: OutboxStorage = {
  load: (userId) => idbGetAllByUser<OutboxRecord>(OUTBOX_STORE, userId),
  put: (record) => idbPut(OUTBOX_STORE, record),
  remove: (id) => idbDelete(OUTBOX_STORE, id),
};

/** Çıkışta: bu kullanıcının bekleyen ve gönderilemeyen kayıtları silinir. */
export async function clearOutbox(userId: string): Promise<void> {
  try {
    await idbDeleteWhere<OutboxRecord>(OUTBOX_STORE, (record) => record.userId === userId);
  } catch {
    // Depo açılamıyorsa silinecek kayıt da yoktur.
  }
}
