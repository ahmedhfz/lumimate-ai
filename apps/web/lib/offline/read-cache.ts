import { CACHE_STORE, idbDeleteWhere, idbGet, idbPut } from "@/lib/offline/idb";

// Okuma önbelleği: son başarılı okumanın verisi cihazda (IndexedDB) saklanır. Veri kancaları önce önbellekten gösterir,
// sonra ağdan tazeler; ağ yoksa ya da okuma düşerse önbellekteki veri "Son güncelleme …" bilgisiyle kalır.
// Anahtar oturumdaki kullanıcının kimliğini içerir (`setCacheUser`): kullanıcı bilinmiyorsa önbellek kapalıdır, başka
// hesabın verisi okunmaz. Veri biçimi değişirse VERSION artırılır; eski girdiler açılışta silinir.

const VERSION = "v1";
/** Bu süreden eski girdiler açılışta silinir (önbellek sınırsız büyümez). */
const MAX_AGE_MS = 45 * 24 * 60 * 60 * 1000;

export type CachedValue<T> = { data: T; savedAt: number };

export type CacheEntry = { key: string; userId: string; name: string; data: unknown; savedAt: number };

/** Önbelleğin deposu: tarayıcıda IndexedDB; testlerde bellek (`createMemoryCacheBackend`). */
export type CacheBackend = {
  get(key: string): Promise<CacheEntry | undefined>;
  put(entry: CacheEntry): Promise<void>;
  deleteWhere(match: (entry: CacheEntry) => boolean): Promise<void>;
};

const indexedDbBackend: CacheBackend = {
  get: (key) => idbGet<CacheEntry>(CACHE_STORE, key),
  put: (entry) => idbPut(CACHE_STORE, entry),
  deleteWhere: (match) => idbDeleteWhere<CacheEntry>(CACHE_STORE, match),
};

let backend: CacheBackend = indexedDbBackend;
let cacheUser: string | null = null;

/** Depoyu değiştirir (null: IndexedDB). Uygulama kodu çağırmaz; birim testleri bellek deposu verir. */
export function setCacheBackend(next: CacheBackend | null) {
  backend = next ?? indexedDbBackend;
}

export function createMemoryCacheBackend(): CacheBackend & { entries: Map<string, CacheEntry> } {
  const entries = new Map<string, CacheEntry>();
  return {
    entries,
    async get(key) {
      return entries.get(key);
    },
    async put(entry) {
      entries.set(entry.key, entry);
    },
    async deleteWhere(match) {
      for (const [key, entry] of entries) if (match(entry)) entries.delete(key);
    },
  };
}

/** Oturumdaki kullanıcı (dashboard kabuğu bağlanınca verir, çıkışta null). */
export function setCacheUser(userId: string | null) {
  cacheUser = userId;
}

function entryKey(userId: string, name: string) {
  return `${userId}|${VERSION}|${name}`;
}

export async function readCache<T>(name: string): Promise<CachedValue<T> | null> {
  const userId = cacheUser;
  if (!userId) return null;
  try {
    const entry = await backend.get(entryKey(userId, name));
    if (!entry || entry.userId !== userId || cacheUser !== userId) return null;
    return { data: entry.data as T, savedAt: entry.savedAt };
  } catch {
    return null;
  }
}

/** Başarılı okumanın verisini saklar; `savedAt` verinin sunucudan alındığı an. Hata yutulur (önbellek isteğe bağlı). */
export async function writeCache<T>(name: string, data: T, savedAt: number = Date.now()): Promise<void> {
  const userId = cacheUser;
  if (!userId) return;
  const entry: CacheEntry = { key: entryKey(userId, name), userId, name, data, savedAt };
  try {
    await backend.put(entry);
  } catch {
    // Kota dolu ya da depo kapalı: önbellek olmadan devam edilir.
  }
}

/**
 * Oturumdaki kullanıcının adı `prefix` ile başlayan girdilerini siler: veri başka bir yoldan değişti ve onu gösteren
 * ekran açık değil (ör. asistan su yazdı); ekran açılınca önbellekteki eski hâl yerine ağdan okunur. Hata yutulur.
 */
export async function invalidateCache(prefix: string): Promise<void> {
  const userId = cacheUser;
  if (!userId) return;
  try {
    await backend.deleteWhere((entry) => entry.userId === userId && entry.name.startsWith(prefix));
  } catch {
    // Silinemezse ekran önce eski hâli gösterir, ağdan okuyunca tazeler.
  }
}

/** Açılışta: başka hesapların, eski sürümün ve süresi geçmiş girdiler silinir. */
export async function pruneCache(userId: string): Promise<void> {
  const prefix = `${userId}|${VERSION}|`;
  const cutoff = Date.now() - MAX_AGE_MS;
  try {
    await backend.deleteWhere((entry) => entry.userId !== userId || !entry.key.startsWith(prefix) || entry.savedAt < cutoff);
  } catch {
    // Silinemezse sonraki açılışta yeniden denenir.
  }
}

/** Çıkışta: bütün önbellek silinir (yeniden okunabilir veridir). */
export async function clearCache(): Promise<void> {
  try {
    await backend.deleteWhere(() => true);
  } catch {
    // Depo açılamıyorsa zaten veri yoktur.
  }
}
