import type { WaterOp, WaterServerState } from "@/lib/features/nutrition/view-model";
import { pruneWaterOps } from "@/lib/features/nutrition/view-model";
import { createClientId } from "@/lib/offline/client-id";
import type { SendResult } from "@/lib/offline/failure";
import { domainOf, type Outbox, type OutboxOp, type OutboxRecord } from "@/lib/offline/outbox";

// Su kartının yazmaları kalıcı kuyruktan gider (outbox.ts): "+" ve "−" çevrimdışıyken de hemen ekrana yansır, sayfa
// kapanıp açılsa da kaybolmaz ve bağlantı gelince sırayla yazılır. Kuyruk sayfaya bağlı değildir (Beslenme'den çıkınca
// da gönderilir); Beslenme ekranı (components/nutrition/use-water-log.ts) bekleyen işlemleri `ops` olarak okur.
// - Ekleme istemcinin ürettiği kimlikle yazılır (add_water_log_with_id): yeniden deneme ikinci kayıt üretmez, "−"
//   henüz yazılmamış eklemenin kimliğini de bilir.
// - "−": gönderilmemiş eklemeyi ağa gitmeden düşürür; gönderilmekte olan ya da yazılmış kaydı siler (silme kuyrukta
//   eklemenin ardından gider; olmayan kayıt başarı sayılır).
// - Biten işlem, yazmadan sonra başlayan bir okuma gelene kadar `ops` içinde "done" olarak kalır (çift sayım olmaz).

export type WaterSend = {
  add(logId: string, day: string, amountMl: number): Promise<SendResult<string>>;
  remove(logId: string): Promise<SendResult<void>>;
};

export type WaterFailure = { error: string; retry: () => void };

export type WaterQueue = {
  add(day: string, amountMl: number): void;
  remove(logId: string, day: string, amountMl: number): void;
  /** Gönderilmemiş işlemi kuyruktan alır. */
  drop(key: number): boolean;
  /** Bekleyen, gönderilen ve okumaya henüz yansımamış biten işlemler (view-model.ts `WaterOp`). */
  getOps(): readonly WaterOp[];
  /** Okuma geldi: yansımış biten işlemler çıkar. */
  prune(server: Pick<WaterServerState, "day" | "fetchedAt">): void;
  subscribe(listener: () => void): () => void;
  /** Ekranda gösterilecek anlık hata (yazma az önce, çevrimiçiyken yapıldı). Dinleyen yoksa hata listeye girer. */
  onFailure(listener: (failure: WaterFailure) => void): () => void;
  /** Her başarılı su yazmasından sonra; `idle`: kuyrukta başka su işlemi kalmadı. */
  onWritten(listener: (info: { idle: boolean }) => void): () => void;
};

type WaterRecordOp = Extract<OutboxOp, { kind: "water.add" | "water.remove" }>;

function isWaterOp(op: OutboxOp): op is WaterRecordOp {
  return domainOf(op.kind) === "water";
}

export function createWaterQueue(
  outbox: Outbox,
  send: WaterSend,
  { clock = () => performance.now(), createId = createClientId }: { clock?: () => number; createId?: () => string } = {},
): WaterQueue {
  const listeners = new Set<() => void>();
  const failureListeners = new Set<(failure: WaterFailure) => void>();
  const writtenListeners = new Set<(info: { idle: boolean }) => void>();
  let done: WaterOp[] = [];
  /** Biten işlemlerin anahtarı (bekleyenler kaydın sırasını kullanır; çakışmasın diye negatif). */
  let doneKey = 0;
  let ops: readonly WaterOp[] = [];
  let lastSnapshot: ReturnType<Outbox["getSnapshot"]> | null = null;

  function rebuild() {
    const snapshot = outbox.getSnapshot();
    lastSnapshot = snapshot;
    const pending = snapshot.pending.flatMap((record): WaterOp[] => {
      if (!isWaterOp(record.op)) return [];
      return [
        {
          key: record.seq,
          day: record.op.day,
          kind: record.op.kind === "water.add" ? "add" : "remove",
          amountMl: record.op.amountMl,
          logId: record.op.logId,
          status: snapshot.sendingId === record.id ? "sending" : "queued",
          completedAt: null,
          cancelled: false,
        },
      ];
    });
    ops = [...done, ...pending];
  }

  function emit() {
    rebuild();
    listeners.forEach((listener) => listener());
  }

  outbox.subscribe(() => {
    const snapshot = outbox.getSnapshot();
    if (snapshot === lastSnapshot) return;
    emit();
  });

  const hasPendingWater = () => outbox.getSnapshot().pending.some((record) => isWaterOp(record.op));

  function run(op: WaterRecordOp, record?: OutboxRecord) {
    const request = async (): Promise<SendResult<string | void>> => {
      const result = op.kind === "water.add" ? await send.add(op.logId, op.day, op.amountMl) : await send.remove(op.logId);
      if (result.ok) {
        // Kayıt kuyruktan çıkmadan önce "done" olarak eklenir: ekrandaki toplam bir kare bile düşmez.
        doneKey -= 1;
        done = [
          ...done,
          {
            key: doneKey,
            day: op.day,
            kind: op.kind === "water.add" ? "add" : "remove",
            amountMl: op.amountMl,
            logId: op.logId,
            status: "done",
            completedAt: clock(),
            cancelled: false,
          },
        ];
      }
      return result;
    };
    void outbox
      .runDurable<string | void>(op, request, { record, present: () => failureListeners.size > 0 })
      .then(({ value }) => {
        if (value.ok) {
          const idle = !hasPendingWater();
          writtenListeners.forEach((listener) => listener({ idle }));
          return;
        }
        if (value.dropped || value.deferred) return;
        // Az önce yapılan yazma reddedildi: ekran "Tekrar dene"li bildirim gösterir; tekrar aynı işlemi yeni kayıtla dener.
        const failure: WaterFailure = {
          error: value.error,
          retry: () => run({ ...op, logId: op.kind === "water.add" ? createId() : op.logId }),
        };
        failureListeners.forEach((listener) => listener(failure));
      });
  }

  outbox.setHandler("water", (record) => {
    if (isWaterOp(record.op)) run(record.op, record);
  });

  rebuild();

  return {
    add(day, amountMl) {
      run({ kind: "water.add", logId: createId(), day, amountMl });
    },
    remove(logId, day, amountMl) {
      run({ kind: "water.remove", logId, day, amountMl });
    },
    drop(key) {
      const record = outbox.getSnapshot().pending.find((item) => item.seq === key && isWaterOp(item.op));
      return record ? outbox.drop(record.id) : false;
    },
    getOps: () => ops,
    prune(server) {
      const next = pruneWaterOps(done, server);
      if (next === done) return;
      done = [...next];
      emit();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    onFailure(listener) {
      failureListeners.add(listener);
      return () => {
        failureListeners.delete(listener);
      };
    },
    onWritten(listener) {
      writtenListeners.add(listener);
      return () => {
        writtenListeners.delete(listener);
      };
    },
  };
}
