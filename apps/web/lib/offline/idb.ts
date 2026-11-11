// Çevrimdışı veri katmanının küçük IndexedDB sarmalayıcısı (bağımlılık yok). İki depo vardır:
// - cache: son okunan veriler (anahtar `${kullanıcı}|v1|${ad}`), çevrimdışıyken gösterilir (read-cache.ts).
// - outbox: gönderilmeyi bekleyen yazmalar (outbox-storage.ts).
// Her kayıt `userId` taşır; başka hesap aynı cihazda öncekinin verisini okumaz ve çıkışta silinir.
// IndexedDB yoksa (gizli pencere kısıtı, eski tarayıcı) ya da açılamazsa işlemler sessizce boş döner: uygulama
// çevrimiçi davranışına düşer.

const DB_NAME = "lumimate-offline";
const DB_VERSION = 1;

export const CACHE_STORE = "cache";
export const OUTBOX_STORE = "outbox";
export type OfflineStoreName = typeof CACHE_STORE | typeof OUTBOX_STORE;

let opening: Promise<IDBDatabase | null> | null = null;

function openDatabase(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch {
      resolve(null);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(CACHE_STORE)) {
        db.createObjectStore(CACHE_STORE, { keyPath: "key" }).createIndex("userId", "userId");
      }
      if (!db.objectStoreNames.contains(OUTBOX_STORE)) {
        db.createObjectStore(OUTBOX_STORE, { keyPath: "id" }).createIndex("userId", "userId");
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      // Başka sekme sürümü yükseltirse bağlantı bırakılır; sonraki işlem yeniden açar.
      db.onversionchange = () => {
        db.close();
        opening = null;
      };
      db.onclose = () => {
        opening = null;
      };
      resolve(db);
    };
    request.onerror = () => resolve(null);
  });
}

export function openOfflineDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  if (!opening) {
    const current = openDatabase().then((db) => {
      if (!db && opening === current) opening = null;
      return db;
    });
    opening = current;
  }
  return opening;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed"));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("IndexedDB transaction failed"));
    transaction.onabort = () => reject(transaction.error ?? new Error("IndexedDB transaction aborted"));
  });
}

/** Kuyruk yazmaları diske yazılmadan tamamlanmış sayılmaz (sekme hemen kapansa da kayıt kalsın). */
function writeOptions(store: OfflineStoreName): IDBTransactionOptions | undefined {
  return store === OUTBOX_STORE ? { durability: "strict" } : undefined;
}

export async function idbGet<T>(store: OfflineStoreName, key: string): Promise<T | undefined> {
  const db = await openOfflineDb();
  if (!db) return undefined;
  return requestResult(db.transaction(store, "readonly").objectStore(store).get(key) as IDBRequest<T | undefined>);
}

export async function idbGetAllByUser<T>(store: OfflineStoreName, userId: string): Promise<T[]> {
  const db = await openOfflineDb();
  if (!db) return [];
  const index = db.transaction(store, "readonly").objectStore(store).index("userId");
  return requestResult(index.getAll(IDBKeyRange.only(userId)) as IDBRequest<T[]>);
}

export async function idbPut<T>(store: OfflineStoreName, value: T): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;
  const transaction = db.transaction(store, "readwrite", writeOptions(store));
  transaction.objectStore(store).put(value);
  await transactionDone(transaction);
}

export async function idbDelete(store: OfflineStoreName, key: string): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;
  const transaction = db.transaction(store, "readwrite", writeOptions(store));
  transaction.objectStore(store).delete(key);
  await transactionDone(transaction);
}

/** `match` true dönen kayıtları siler (imleçle; depo küçüktür). */
export async function idbDeleteWhere<T>(store: OfflineStoreName, match: (value: T) => boolean): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;
  const transaction = db.transaction(store, "readwrite", writeOptions(store));
  const request = transaction.objectStore(store).openCursor();
  request.onsuccess = () => {
    const cursor = request.result;
    if (!cursor) return;
    if (match(cursor.value as T)) cursor.delete();
    cursor.continue();
  };
  await transactionDone(transaction);
}
