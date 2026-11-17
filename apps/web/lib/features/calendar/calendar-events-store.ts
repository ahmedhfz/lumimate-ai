import {
  CALENDAR_EVENTS_CACHE_PREFIX,
  CALENDAR_FRESH_MS,
  CALENDAR_INACTIVE_RECHECK_MS,
  CALENDAR_RETRY_MS,
  calendarEventsCacheKey,
  parseCachedPayload,
  parseCalendarEventsResponse,
  type CalendarConnectionState,
  type CalendarEventsPayload,
  type CalendarRange,
} from "./calendar-events-model";

// Plan ve Bugün'ün Google Takvim etkinlik deposu (React'tan bağımsız; bağımlılıklar verilir, birim testli).
//
// Tazelik: her aralık (Plan'ın ayı ya da Bugün'ün ayı; aynı aydaysa ikisi aynı aralıktır) bellekte tutulur. Ekran bir
// aralığı ister (`retain`); bellekte yoksa önce cihazdaki önbellek gösterilir, veri `CALENDAR_FRESH_MS`'ten eskiyse
// arka planda sunucudan okunur. Ekran açılışı ağı beklemez. Sekmeye dönüş, bağlantının gelmesi ve dakikalık kontrol
// (`refreshStale`) yalnız eskimiş aralıkları okur; başarısız okuma `CALENDAR_RETRY_MS` dolmadan tekrarlanmaz.
// `invalidate` (asistan takvime yazdı, Ayarlar'da seçim değişti, bağlantı kesildi) bekleyen her şeyi eskimiş sayar,
// cihazdaki önbelleği siler ve açık aralıkları hemen okur.
// Bağlantı yoksa ya da yenilenmesi gerekiyorsa bellekteki ve cihazdaki etkinlikler silinir (kullanıcı izni geri almış
// olabilir); ekranlar etkinliksiz, bugünkü gibi çalışır.

export type CalendarEventsFetchResult =
  | { ok: true; body: unknown }
  | { ok: false; reason: "offline" | "http" | "network" };

export type CalendarEventsStoreDeps = {
  fetchEvents: (range: CalendarRange) => Promise<CalendarEventsFetchResult>;
  readCache: (name: string) => Promise<{ data: unknown; savedAt: number } | null>;
  writeCache: (name: string, data: unknown, savedAt: number) => Promise<void>;
  invalidateCache: (prefix: string) => Promise<void>;
  isOnline: () => boolean;
  now: () => number;
};

export type CalendarRangeSnapshot = {
  connection: CalendarConnectionState;
  /** null: aralık için henüz veri yok (yükleniyor ya da hiç okunamadı). */
  payload: CalendarEventsPayload | null;
  /** Verinin sunucudan alındığı an (önbellekten geliyorsa önbelleğe yazıldığı an). */
  fetchedAt: number | null;
  /** Son okuma başarısızdı ya da veri önbellekten ve eski: arayüz yine gösterir. */
  stale: boolean;
};

type Entry = {
  range: CalendarRange;
  payload: CalendarEventsPayload | null;
  fetchedAt: number | null;
  stale: boolean;
  lastAttemptAt: number | null;
  /** Önbellek okuması bitti (önbellekten gösterim bir kez denenir). */
  cacheChecked: boolean;
  retained: number;
  inflight: Promise<void> | null;
  /** Her `invalidate`'te artan sayaç: geçersizlemeden önce başlamış okumanın sonucu yazılmaz. */
  generation: number;
};

export type CalendarEventsStore = {
  retain(range: CalendarRange): () => void;
  getSnapshot(range: CalendarRange): CalendarRangeSnapshot;
  subscribe(listener: () => void): () => void;
  refreshStale(): void;
  invalidate(): void;
  getConnection(): CalendarConnectionState;
};

const EMPTY_SNAPSHOT_BY_CONNECTION = new Map<CalendarConnectionState, CalendarRangeSnapshot>();

function emptySnapshot(connection: CalendarConnectionState): CalendarRangeSnapshot {
  let snapshot = EMPTY_SNAPSHOT_BY_CONNECTION.get(connection);
  if (!snapshot) {
    snapshot = { connection, payload: null, fetchedAt: null, stale: false };
    EMPTY_SNAPSHOT_BY_CONNECTION.set(connection, snapshot);
  }
  return snapshot;
}

export function createCalendarEventsStore(deps: CalendarEventsStoreDeps): CalendarEventsStore {
  const entries = new Map<string, Entry>();
  const snapshots = new Map<string, CalendarRangeSnapshot>();
  const listeners = new Set<() => void>();
  let connection: CalendarConnectionState = "unknown";
  let generation = 0;
  let inactiveUntil: number | null = null;

  function emit() {
    snapshots.clear();
    for (const listener of listeners) listener();
  }

  function entryFor(range: CalendarRange): Entry {
    const key = calendarEventsCacheKey(range);
    let entry = entries.get(key);
    if (!entry) {
      entry = {
        range: { from: range.from, to: range.to },
        payload: null,
        fetchedAt: null,
        stale: false,
        lastAttemptAt: null,
        cacheChecked: false,
        retained: 0,
        inflight: null,
        generation,
      };
      entries.set(key, entry);
    }
    return entry;
  }

  /**
   * Bağlantı etkin değil: etkinlikler her yerden silinir. Durum `CALENDAR_INACTIVE_RECHECK_MS` boyunca yeniden
   * sorulmaz (bağlı olmayan kullanıcıda her dakika istek atılmaz); bağlanma OAuth dönüşünde sayfa yeniden yüklendiği,
   * Ayarlar'daki değişiklikler de `invalidate` çağırdığı için bu bekleme kullanıcının kendi işlemini geciktirmez.
   */
  function dropAll(next: CalendarConnectionState) {
    connection = next;
    inactiveUntil = deps.now() + CALENDAR_INACTIVE_RECHECK_MS;
    for (const [key, entry] of entries) {
      if (entry.retained === 0) {
        entries.delete(key);
        continue;
      }
      entry.payload = null;
      entry.fetchedAt = null;
      entry.stale = false;
    }
    void deps.invalidateCache(CALENDAR_EVENTS_CACHE_PREFIX);
  }

  function isFresh(entry: Entry): boolean {
    return entry.fetchedAt !== null && !entry.stale && deps.now() - entry.fetchedAt < CALENDAR_FRESH_MS;
  }

  function canRetry(entry: Entry): boolean {
    return entry.lastAttemptAt === null || deps.now() - entry.lastAttemptAt >= CALENDAR_RETRY_MS;
  }

  async function load(entry: Entry): Promise<void> {
    const startedGeneration = generation;
    entry.lastAttemptAt = deps.now();
    const result = await deps.fetchEvents(entry.range);
    if (startedGeneration !== generation) return;
    const parsed = result.ok ? parseCalendarEventsResponse(result.body) : null;
    if (!parsed) {
      // Okunamadı (çevrimdışı, sunucu, Google): gösterilen veri kalır, eskimiş sayılır.
      if (entry.payload) entry.stale = true;
      emit();
      return;
    }
    if (parsed.connection !== "active") {
      dropAll(parsed.connection);
      emit();
      return;
    }
    connection = "active";
    const fetchedAt = deps.now();
    entry.payload = parsed.payload;
    entry.fetchedAt = fetchedAt;
    entry.stale = false;
    void deps.writeCache(calendarEventsCacheKey(entry.range), parsed.payload, fetchedAt);
    emit();
  }

  function inactiveWait(): boolean {
    return (
      (connection === "not_connected" || connection === "needs_reauth") &&
      inactiveUntil !== null &&
      deps.now() < inactiveUntil
    );
  }

  function fetchEntry(entry: Entry, force = false) {
    if (entry.inflight) return;
    if (connection === "disabled") return;
    if (!deps.isOnline()) return;
    if (!force && (isFresh(entry) || !canRetry(entry) || inactiveWait())) return;
    const promise: Promise<void> = load(entry).finally(() => {
      if (entry.inflight === promise) entry.inflight = null;
    });
    entry.inflight = promise;
  }

  async function showCachedThenFetch(entry: Entry) {
    if (!entry.cacheChecked) {
      entry.cacheChecked = true;
      const startedGeneration = generation;
      const cached = await deps.readCache(calendarEventsCacheKey(entry.range)).catch(() => null);
      const payload = cached ? parseCachedPayload(cached.data) : null;
      // Ağ cevabı önce geldiyse ya da bu arada geçersizlendiyse önbellek yok sayılır.
      if (payload && cached && entry.payload === null && startedGeneration === generation && connection !== "not_connected" && connection !== "needs_reauth" && connection !== "disabled") {
        entry.payload = payload;
        entry.fetchedAt = cached.savedAt;
        entry.stale = false;
        emit();
      }
    }
    fetchEntry(entry);
  }

  return {
    retain(range) {
      const entry = entryFor(range);
      entry.retained += 1;
      void showCachedThenFetch(entry);
      return () => {
        entry.retained = Math.max(0, entry.retained - 1);
      };
    },

    getSnapshot(range) {
      const key = calendarEventsCacheKey(range);
      const entry = entries.get(key);
      if (!entry) return emptySnapshot(connection);
      let snapshot = snapshots.get(key);
      if (!snapshot) {
        snapshot = { connection, payload: entry.payload, fetchedAt: entry.fetchedAt, stale: entry.stale };
        snapshots.set(key, snapshot);
      }
      return snapshot;
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    refreshStale() {
      for (const entry of entries.values()) if (entry.retained > 0) fetchEntry(entry);
    },

    invalidate() {
      generation += 1;
      for (const [key, entry] of entries) {
        if (entry.retained === 0) {
          entries.delete(key);
          continue;
        }
        entry.stale = true;
        entry.lastAttemptAt = null;
        entry.inflight = null;
      }
      // Bağlantı durumu da yeniden sorulur (ör. Ayarlar'da bağlandı ya da kesildi).
      if (connection !== "disabled") connection = "unknown";
      inactiveUntil = null;
      void deps.invalidateCache(CALENDAR_EVENTS_CACHE_PREFIX);
      for (const entry of entries.values()) fetchEntry(entry, true);
      emit();
    },

    getConnection() {
      return connection;
    },
  };
}
