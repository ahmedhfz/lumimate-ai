"use client";

import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useId,
  useMemo,
  useSyncExternalStore,
  useState,
  type ReactNode,
} from "react";
import { isOnline, subscribeConnectivity } from "@/lib/offline/connectivity";
import { domainOf, type OutboxSnapshot } from "@/lib/offline/outbox";
import { getOfflineRuntime, type OfflineRuntime } from "@/lib/offline/runtime";

// Çevrimdışı katmanın React yüzü: sağlayıcı (dashboard kabuğu), bağlantı ve kuyruk durumu, bekleyen görevler ve
// gösterilen verinin yaşı ("Son güncelleme 14:32"). Sunucu çiziminde ve hidrasyon karesinde durum "çevrimiçi, kuyruk
// boş"tur; gerçek durum bağlandıktan sonra gelir (hidrasyon uyuşmazlığı olmaz).

const OfflineRuntimeContext = createContext<OfflineRuntime | null>(null);

/** Dashboard kabuğu bağlar; `userId` sunucunun oturum kararından gelir (ağ gerekmeden bilinir). */
export function OfflineProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const [runtime] = useState<OfflineRuntime | null>(() => (typeof window === "undefined" ? null : getOfflineRuntime(userId)));
  // Saklı yazmalar, alt ağaç kendi işleyicilerini bağladıktan sonra yüklenir (çocuk effect'leri önce çalışır): görev ve
  // su kayıtları kaydedildikleri sırayla kuyruğa girer. Yükleme bir kezdir.
  useEffect(() => {
    void runtime?.outbox.load();
  }, [runtime]);
  return createElement(OfflineRuntimeContext.Provider, { value: runtime }, children);
}

export function useOfflineRuntime(): OfflineRuntime | null {
  return useContext(OfflineRuntimeContext);
}

const EMPTY_SNAPSHOT: OutboxSnapshot = { pending: [], failed: [], sendingId: null, gate: "open", loaded: false };
const noopSubscribe = () => () => {};
const emptySnapshot = () => EMPTY_SNAPSHOT;

export function useOutboxSnapshot(): OutboxSnapshot {
  const runtime = useOfflineRuntime();
  return useSyncExternalStore(
    runtime ? runtime.outbox.subscribe : noopSubscribe,
    runtime ? runtime.outbox.getSnapshot : emptySnapshot,
    emptySnapshot,
  );
}

const serverOnline = () => true;

/** Bağlantı durumu (tarayıcı olayı + Supabase isteklerinin sonucu; lib/offline/connectivity.ts). */
export function useOnline(): boolean {
  return useSyncExternalStore(subscribeConnectivity, isOnline, serverOnline);
}

/** İnternet gerektiren eylemler (düzenleme, silme, öğün analizi…) şu an yapılabilir mi: çevrimiçi ve oturum geçerli. */
export function useCanWriteOnline(): boolean {
  const online = useOnline();
  const { gate } = useOutboxSnapshot();
  return online && gate !== "auth";
}

const noIds: ReadonlySet<string> = new Set();

/**
 * Gönderilmeyi bekleyen görev yazmalarının görev kimlikleri ("bekliyor" işareti). Yalnız kuyruk gerçekten beklerken
 * dolar (çevrimdışı, oturum yenilenmeli, yeniden deneme); çevrimiçi anlık yazmada işaret yanıp sönmez.
 */
export function usePendingTaskIds(): ReadonlySet<string> {
  const snapshot = useOutboxSnapshot();
  return useMemo(() => {
    const waiting = snapshot.gate !== "open";
    const ids = snapshot.pending.flatMap((record) =>
      domainOf(record.op.kind) === "task" && (waiting || record.attempts > 0) && "taskId" in record.op ? [record.op.taskId] : [],
    );
    return ids.length ? new Set(ids) : noIds;
  }, [snapshot]);
}

// ---------- Gösterilen verinin yaşı ----------

/** `syncedAt`: verinin sunucudan son alındığı an; `stale`: son tazeleme düştü ya da veri önbellekten. */
export type DataAge = { syncedAt: number | null; stale: boolean };

const EMPTY_AGE: DataAge = { syncedAt: null, stale: false };
const ages = new Map<string, DataAge>();
const ageListeners = new Set<() => void>();
let ageSnapshot: DataAge = EMPTY_AGE;

function publishAges() {
  let syncedAt: number | null = null;
  let stale = false;
  for (const age of ages.values()) {
    if (age.syncedAt !== null && (syncedAt === null || age.syncedAt < syncedAt)) syncedAt = age.syncedAt;
    stale ||= age.stale;
  }
  if (syncedAt !== ageSnapshot.syncedAt || stale !== ageSnapshot.stale) ageSnapshot = { syncedAt, stale };
  ageListeners.forEach((listener) => listener());
}

function subscribeAges(listener: () => void) {
  ageListeners.add(listener);
  return () => {
    ageListeners.delete(listener);
  };
}

/**
 * Ekrandaki bir veri kaynağı yaşını bildirir (bağlı olduğu sürece). Kabuktaki şerit, görünen verilerin en eskisini
 * "Son güncelleme …" olarak gösterir.
 */
export function useReportDataAge(syncedAt: number | null, stale: boolean) {
  const id = useId();
  useEffect(() => {
    ages.set(id, { syncedAt, stale });
    publishAges();
  }, [id, syncedAt, stale]);
  useEffect(
    () => () => {
      ages.delete(id);
      publishAges();
    },
    [id],
  );
}

export function useDataAge(): DataAge {
  return useSyncExternalStore(subscribeAges, () => ageSnapshot, () => EMPTY_AGE);
}
