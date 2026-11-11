import { createSerialQueue, type SerialQueue } from "@/lib/features/tasks/mutation-queue";
import type { TaskFormValues } from "@/lib/features/tasks/types";
import { createClientId } from "@/lib/offline/client-id";
import type { SendResult } from "@/lib/offline/failure";
import { GateClosedError, type GateState, type SendGate } from "@/lib/offline/send-gate";

// Kalıcı yazma kuyruğu (outbox). Görev ve su yazmaları tek bir sıra kuyruğundan gider (mutation-queue.ts); çevrimdışı
// yapılabilen yazmalar ayrıca cihazda saklanır, böylece sayfa kapanıp açılsa da kaybolmaz:
// - Kayıt gönderilmeden önce yazılır, sunucu kabul edince silinir.
// - Kapı (send-gate.ts) kapalıyken kayıt bekler: bağlantı yoksa bağlantıyı, oturum geçersizse yeniden girişi. 401'de
//   kayıt atılmaz. Ağ hatası ve geçici sunucu hatası beklemeli yeniden denenir; sıra korunur (arkadakiler bekler).
// - Kalıcı hatada (doğrulama, RLS, "bulunamadı") kayıt kuyruktan çıkar. Kullanıcı yazmayı az önce, çevrimiçiyken yaptıysa
//   hatayı çağıranın bildirimi gösterir ("Tekrar dene"li toast); bekleyip sonradan gönderilen yazmanın hatası ise
//   "Gönderilemedi" listesine girer (Tekrar dene / Vazgeç) ve cihazda kalır.
// - Açılışta saklı kayıtlar sırayla yeniden kuyruğa girer (`load`): her tür, iyimser hâlini kuran kendi işleyicisine
//   verilir (görevler use-dashboard-data.ts, su water-queue.ts). Yükleme bitene kadar yeni yazmalar bekler; açılışta
//   yapılan dokunuş eski kaydın önüne geçmez.
// Görev ve su kayıtlarının kimliği istemcide üretilir (client-id.ts): yeniden deneme aynı kaydı bulur, bağlı yazmalar
// (eklenen görevi tamamlamak) eşleme tutmadan aynı kimliği kullanır.

export type OutboxOp =
  | { kind: "task.create"; taskId: string; values: TaskFormValues }
  | { kind: "task.complete"; taskId: string; completed: boolean; completedAt: string | null }
  | { kind: "water.add"; logId: string; day: string; amountMl: number }
  | { kind: "water.remove"; logId: string; day: string; amountMl: number };

export type OutboxKind = OutboxOp["kind"];
export type OutboxDomain = "task" | "water";

export type OutboxRecord = {
  id: string;
  /** Sıra (yeniden yüklemede kayıtlar buna göre kuyruğa girer). */
  seq: number;
  userId: string;
  op: OutboxOp;
  createdAt: number;
  attempts: number;
  status: "pending" | "failed";
  /** Gönderilemeyen kaydın kullanıcıya gösterilen nedeni. */
  error: string | null;
};

export type OutboxStorage = {
  load(userId: string): Promise<OutboxRecord[]>;
  put(record: OutboxRecord): Promise<void>;
  remove(id: string): Promise<void>;
};

/**
 * Kuyruktan geçen yazmanın sonucu. `deferred`: hata "Gönderilemedi" listesine girdi (çağıran ayrıca bildirmez).
 * `dropped`: kayıt gönderilmeden kuyruktan alındı (ör. su eklemesi gönderilmeden geri alındı).
 */
export type DurableResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; deferred: boolean; dropped?: boolean };

export type OutboxSnapshot = {
  /** Gönderilmeyi bekleyen ve gönderilmekte olan kayıtlar (sırayla). */
  pending: readonly OutboxRecord[];
  /** Gönderilemeyen kayıtlar (kullanıcı kararı bekler). */
  failed: readonly OutboxRecord[];
  sendingId: string | null;
  gate: GateState;
  /** Saklı kayıtlar okundu. */
  loaded: boolean;
};

export type ReplayHandler = (record: OutboxRecord) => void;

export type RunDurableOptions = {
  /** Var olan kayıt (açılışta yeniden yükleme ya da "Tekrar dene"); verilmezse yeni kayıt yazılır. */
  record?: OutboxRecord;
  /** Hatayı gösterecek biri var mı (yoksa kalıcı hata listeye girer). Varsayılan: var. */
  present?: () => boolean;
};

export type Outbox = {
  /** Sıra kuyruğu (yalnız çevrimiçi yazmalar da buradan gider; yükleme bitene kadar bekler). */
  readonly queue: SerialQueue;
  runDurable<T>(op: OutboxOp, send: () => Promise<SendResult<T>>, options?: RunDurableOptions): Promise<{ value: DurableResult<T>; idle: boolean }>;
  load(): Promise<void>;
  setHandler(domain: OutboxDomain, handler: ReplayHandler | null): void;
  /** Henüz gönderilmeye başlanmamış kaydı kuyruktan alır (true: alındı). */
  drop(recordId: string): boolean;
  /** Gönderilemeyen kaydı yeniden kuyruğa koyar (iyimser hâli işleyicisi kurar). */
  retry(recordId: string): void;
  /** Gönderilemeyen kayıttan vazgeçilir. */
  discard(recordId: string): void;
  getSnapshot(): OutboxSnapshot;
  subscribe(listener: () => void): () => void;
  dispose(): void;
};

export function domainOf(kind: OutboxKind): OutboxDomain {
  return kind.startsWith("task.") ? "task" : "water";
}

const bySeq = (left: OutboxRecord, right: OutboxRecord) => left.seq - right.seq;

export function createOutbox({
  userId,
  storage,
  gate,
  now = Date.now,
  createId = createClientId,
}: {
  userId: string;
  storage: OutboxStorage;
  gate: SendGate;
  now?: () => number;
  createId?: () => string;
}): Outbox {
  const inner = createSerialQueue();
  const records = new Map<string, OutboxRecord>();
  const handlers = new Map<OutboxDomain, ReplayHandler>();
  const listeners = new Set<() => void>();
  /** İşleyicisi henüz bağlanmamış saklı kayıtlar. */
  let waitingReplays: OutboxRecord[] = [];
  let sendingId: string | null = null;
  let loaded = false;
  let loading: Promise<void> | null = null;
  let disposed = false;
  let lastSeq = 0;
  let snapshot: OutboxSnapshot | null = null;
  let waiting = 0;

  let releaseBarrier: () => void = () => {};
  let barrierOpen = false;
  const barrier = new Promise<void>((resolve) => {
    releaseBarrier = () => {
      barrierOpen = true;
      resolve();
    };
  });

  // Depo yazmaları tek zincirde sırayla gider (kayıt yazılmadan silinmesi yarışmaz). Hata kuyruğu durdurmaz.
  let writes: Promise<void> = Promise.resolve();
  function persist(write: () => Promise<void>) {
    writes = writes.then(write).catch((error: unknown) => {
      console.error("[outbox] storage_failed", error instanceof Error ? error.message : "");
    });
  }

  function emit() {
    snapshot = null;
    listeners.forEach((listener) => listener());
  }

  const unsubscribeGate = gate.subscribe(emit);

  function nextSeq() {
    lastSeq = Math.max(lastSeq + 1, now());
    return lastSeq;
  }

  function save(record: OutboxRecord) {
    records.set(record.id, record);
    persist(() => storage.put(record));
    emit();
  }

  function forget(id: string) {
    if (!records.delete(id)) return;
    persist(() => storage.remove(id));
    emit();
  }

  function dispatch(record: OutboxRecord) {
    const handler = handlers.get(domainOf(record.op.kind));
    if (handler) handler(record);
    else waitingReplays.push(record);
  }

  const queue: SerialQueue = {
    get busy() {
      return waiting > 0 || inner.busy;
    },
    async run<T>(task: () => Promise<T>) {
      if (!barrierOpen) {
        waiting += 1;
        try {
          await barrier;
        } finally {
          waiting -= 1;
        }
      }
      return inner.run(task);
    },
  };

  async function sendUntilSettled<T>(
    id: string,
    send: () => Promise<SendResult<T>>,
    options: RunDurableOptions,
    blockedAtStart: boolean,
  ): Promise<DurableResult<T>> {
    let authFailures = 0;
    const dropped: DurableResult<T> = { ok: false, error: "", deferred: true, dropped: true };
    for (;;) {
      if (records.get(id)?.status !== "pending") return dropped;
      await gate.ready();
      const current = records.get(id);
      if (!current || current.status !== "pending") return dropped;

      // Yalnız istek yoldayken "gönderiliyor" sayılır: kapıda bekleyen kayıt hâlâ geri alınabilir (drop).
      sendingId = id;
      emit();
      let result: SendResult<T>;
      try {
        result = await send();
      } catch (error) {
        console.error("[outbox] send_threw", error instanceof Error ? error.message : "");
        result = { ok: false, error: "", kind: "permanent" };
      } finally {
        sendingId = null;
      }

      if (result.ok) {
        forget(id);
        return { ok: true, data: result.data };
      }

      const latest = records.get(id) ?? current;
      if (result.kind === "permanent") {
        const deferred =
          Boolean(options.record) || latest.attempts > 0 || blockedAtStart || !(options.present?.() ?? true);
        if (deferred) save({ ...latest, status: "failed", error: result.error || "Gönderilemedi." });
        else forget(id);
        return { ok: false, error: result.error, deferred };
      }

      save({ ...latest, attempts: latest.attempts + 1 });
      if (result.kind === "network") {
        gate.networkFailed();
      } else if (result.kind === "auth") {
        // Tazelenen oturum yine reddedilirse (ör. hesap kapatıldı) döngü sunucuyu yormaz: kuyruk donar.
        authFailures += 1;
        if (authFailures >= 2) gate.freezeAuth();
        else await gate.recoverAuth();
      } else {
        await gate.backoff(latest.attempts + 1);
      }
    }
  }

  function runDurable<T>(op: OutboxOp, send: () => Promise<SendResult<T>>, options: RunDurableOptions = {}) {
    // Kapanmış kuyruk (çıkış yapıldı) yeni kayıt yazmaz: silinen veri geri gelmesin.
    if (disposed) return Promise.resolve({ value: { ok: false, error: "", deferred: true, dropped: true } as DurableResult<T>, idle: true });
    const record: OutboxRecord = options.record
      ? { ...options.record, status: "pending", error: null }
      : { id: createId(), seq: nextSeq(), userId, op, createdAt: now(), attempts: 0, status: "pending", error: null };
    const blockedAtStart = gate.state === "offline" || gate.state === "auth";
    save(record);

    const job = async (): Promise<DurableResult<T>> => {
      if (disposed) return { ok: false, error: "", deferred: true, dropped: true };
      try {
        return await sendUntilSettled(record.id, send, options, blockedAtStart);
      } catch (error) {
        // Kabuk söküldü (çıkış): kayıt cihazda kalır, sonraki açılışta gönderilir.
        if (error instanceof GateClosedError) return { ok: false, error: "", deferred: true, dropped: true };
        throw error;
      } finally {
        emit();
      }
    };
    // Saklı kayıt (yükleme sırasında) beklemeden kuyruğa girer; yeni yazmalar yüklemenin ardından.
    return options.record ? inner.run(job) : queue.run(job);
  }

  /**
   * Saklı kayıtlar kaydedildikleri sırayla işleyicilerine verilir. İşleyicisi henüz bağlanmamış türde durulur ve
   * arkadakiler de bekler (sıra türler arasında da korunur); işleyici bağlanınca kalanlar sırayla verilir.
   */
  function flushReplays() {
    while (waitingReplays.length > 0) {
      const [record] = waitingReplays;
      const handler = handlers.get(domainOf(record.op.kind));
      if (!handler) return;
      waitingReplays = waitingReplays.slice(1);
      if (records.get(record.id) === record) handler(record);
    }
  }

  async function loadStored() {
    let stored: OutboxRecord[] = [];
    try {
      stored = (await storage.load(userId)).filter((record) => record.userId === userId).sort(bySeq);
    } catch (error) {
      console.error("[outbox] load_failed", error instanceof Error ? error.message : "");
    }
    if (disposed) return;
    for (const record of stored) {
      lastSeq = Math.max(lastSeq, record.seq);
      if (!records.has(record.id)) records.set(record.id, record);
    }
    loaded = true;
    emit();
    waitingReplays = stored.filter((record) => record.status === "pending" && records.get(record.id) === record);
    flushReplays();
    // Yeni yazmalar saklı kayıtların ardından gider. İşleyicisi hiç bağlanmayan kayıt yeni yazmaları süresiz
    // bekletmesin diye bekleme burada biter (dashboard'da bütün işleyiciler yüklemeden önce bağlanır).
    releaseBarrier();
  }

  return {
    queue,
    runDurable,
    load() {
      // Bir kez yüklenir (kabuk yeniden bağlansa da kayıtlar iki kez kuyruğa girmez).
      loading ??= loadStored();
      return loading;
    },
    setHandler(domain, handler) {
      if (handler) handlers.set(domain, handler);
      else handlers.delete(domain);
      if (handler && loaded) flushReplays();
    },
    drop(recordId) {
      const record = records.get(recordId);
      if (!record || record.status !== "pending" || sendingId === recordId) return false;
      forget(recordId);
      return true;
    },
    retry(recordId) {
      const record = records.get(recordId);
      if (!record || record.status !== "failed") return;
      const pending: OutboxRecord = { ...record, status: "pending", attempts: 0, error: null };
      records.set(recordId, pending);
      emit();
      dispatch(pending);
    },
    discard(recordId) {
      const record = records.get(recordId);
      if (record?.status === "failed") forget(recordId);
    },
    getSnapshot() {
      if (!snapshot) {
        const all = [...records.values()].sort(bySeq);
        snapshot = {
          pending: all.filter((record) => record.status === "pending"),
          failed: all.filter((record) => record.status === "failed"),
          sendingId,
          gate: gate.state,
          loaded,
        };
      }
      return snapshot;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispose() {
      disposed = true;
      unsubscribeGate();
      listeners.clear();
      handlers.clear();
      releaseBarrier();
    },
  };
}

/** Bellekte depo (testler ve IndexedDB olmayan ortam). */
export function createMemoryOutboxStorage(initial: OutboxRecord[] = []): OutboxStorage & { records: Map<string, OutboxRecord> } {
  const stored = new Map(initial.map((record) => [record.id, record]));
  return {
    records: stored,
    async load(userId) {
      return [...stored.values()].filter((record) => record.userId === userId);
    },
    async put(record) {
      stored.set(record.id, record);
    },
    async remove(id) {
      stored.delete(id);
    },
  };
}
