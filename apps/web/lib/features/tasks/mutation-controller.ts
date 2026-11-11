import type { MutationResult } from "@lumimate/shared";
import type { SerialQueue } from "@/lib/features/tasks/mutation-queue";
import {
  applyFormValues,
  buildOptimisticTask,
  createTempTaskId,
  endRecurrence,
  isTempTaskId,
  patchTask,
  removeTask,
  revertFormFields,
  upsertTask,
  type ListTransform,
  type OptimisticJournal,
  type TaskIdRegistry,
} from "@/lib/features/tasks/optimistic";
import type { AppTask, TaskFormValues } from "@/lib/features/tasks/types";
import { createClientId } from "@/lib/offline/client-id";
import type { SendResult } from "@/lib/offline/failure";
import type { DurableResult, Outbox, OutboxOp, OutboxRecord } from "@/lib/offline/outbox";

// İyimser görev yazmaları (React'ten bağımsız, birim testli). Her işlem değişikliği listeye hemen uygular, isteği sıra
// kuyruğuna koyar ve sunucu cevabını `settled` ile verir; hata olursa yalnız kendi değişikliğini geri alır (araya giren
// başka işlemlerin iyimser hâli korunur). Kuyruk boşalınca kanca listeyi sunucudan yeniden okur ve son durum kesinleşir.
// Bu arada gelen okumalar (aralık değişimi) atılmaz: değişiklik günlüğü (OptimisticJournal) onların üstüne uygulanır.
//
// Kalıcı kuyruk (`durable`, lib/offline/outbox.ts): tekrarsız görev ekleme ve tamamlama/geri açma cihazda saklanır,
// çevrimdışıyken bekler ve sayfa kapanıp açılsa da gider (açılışta `replay`). Eklenen görevin kimliğini istemci üretir
// (UUID) ve sunucu aynı kimlikle yazar (create_task_with_id): yeniden deneme çift görev üretmez. Düzenleme, silme, geri
// yükleme, tekrar kuralı ve tekrarlı ekleme internet ister; aynı sıra kuyruğundan ama saklanmadan gider.
//
// Geçici kimlik: tekrarlı görevin ilk örneği sunucu cevabından önce `tmp-…` kimliğiyle listeye girer (kimliği sunucu
// üretir). Kullanıcı bu arada onu tamamlar ya da silerse istek kuyrukta oluşturmanın ardından gider ve kimlik o anda
// çözülür (TaskIdRegistry). Oluşturma başarısızsa bağlı istekler sunucuya gitmez ve başarı sayılır: görev zaten geri
// alınmıştır, hatayı oluşturma anlatır. Kalıcı kuyruk yoksa (testler) bütün eklemeler bu yolu kullanır.

export type TaskMutationApi = {
  /** `values.recurrence` varsa tekrarlı görev oluşturur; dönen kimlik ilk örneğindir. */
  create(values: TaskFormValues): Promise<MutationResult<string>>;
  update(id: string, values: TaskFormValues): Promise<MutationResult<void>>;
  /** Görevin mevcut durumuna göre tamamlar ya da yeniden açar (toggleTaskStatus). */
  setCompletion(task: AppTask): Promise<MutationResult<void>>;
  archive(id: string): Promise<MutationResult<string>>;
  restore(task: AppTask): Promise<MutationResult<string>>;
  stopRecurrence(recurrenceId: string): Promise<MutationResult<number>>;
  updateRecurrence(recurrenceId: string, values: TaskFormValues): Promise<MutationResult<void>>;
};

export type TaskMutationHooks = {
  /** Değişikliği görev listelerine uygular (iyimser değişiklik ya da hatada geri alma); eşzamanlı çağrılır. */
  apply(transform: ListTransform): void;
  /** Görevin listelerdeki güncel hâli. */
  find(id: string): AppTask | null;
  /** Her sunucu cevabından sonra (geri alma uygulandıktan sonra): idle = başka görev yazması kalmadı. */
  settled(info: { ok: boolean; idle: boolean }): void;
};

/** Kalıcı kuyruk ve onun gönderdiği yazmalar (kimlik hata türüyle döner; bkz. lib/offline/failure.ts). */
export type TaskDurableApi = {
  outbox: Pick<Outbox, "runDurable">;
  create(taskId: string, values: TaskFormValues): Promise<SendResult<string>>;
  setCompletion(taskId: string, completed: boolean): Promise<SendResult<void>>;
};

export type TaskMutationController = ReturnType<typeof createTaskMutationController>;

/**
 * İşlemin sonucu. `deferred`: bekleyip sonradan gönderilen yazma reddedildi ve "Gönderilemedi" listesine girdi; çağıran
 * ayrıca bildirim göstermez.
 */
export type TaskWriteResult = MutationResult<void> & { deferred?: boolean };

type Settled = Promise<TaskWriteResult>;

/** Sıra kuyruğunun ya da kalıcı kuyruğun sonucu (ortak alanlar). */
type Outcome<T> = MutationResult<T> | DurableResult<T>;

type DeletionRecord = {
  /** "Geri al" basıldı (silme sunucuda bitmemiş olabilir). */
  undone: boolean;
  /** Arşivleme isteğinin sonucu (istek bitince yazılır; geri yükleme kuyrukta ondan sonra çalışır). */
  result?: MutationResult<string>;
};

const OK: TaskWriteResult = { ok: true, data: undefined };

function failure(error: string, deferred = false): TaskWriteResult {
  return deferred ? { ok: false, error, deferred } : { ok: false, error };
}

function failureOf<T>(value: Outcome<T> & { ok: false }): TaskWriteResult {
  return failure(value.error, "deferred" in value ? value.deferred : false);
}

export function createTaskMutationController({
  queue,
  api,
  ids,
  journal,
  hooks,
  durable,
  now = () => new Date(),
  createId = createTempTaskId,
  createClientTaskId = createClientId,
}: {
  queue: SerialQueue;
  api: TaskMutationApi;
  ids: TaskIdRegistry;
  /** Okumalar iyimser durumu ezmesin: sunucu listesine bekleyen değişiklikler yeniden uygulanır. */
  journal: OptimisticJournal;
  hooks: TaskMutationHooks;
  /** Kalıcı kuyruk; verilmezse ekleme ve tamamlama da yalnız bellekteki sıradan gider. */
  durable?: TaskDurableApi;
  now?: () => Date;
  /** Sunucu kimliğini beklemeyen yolun (tekrarlı ekleme, kalıcı kuyruk yoksa her ekleme) geçici kimliği. */
  createId?: () => string;
  /** Kalıcı kuyruktaki eklemenin istemci kimliği (UUID). */
  createClientTaskId?: () => string;
}) {
  const deletions = new Map<string, DeletionRecord>();

  /** Kullanıcı görevi sildi ve geri almadı: görevin geri gelmesi (ör. başarısız düzenlemenin geri alınması) istenmez. */
  const removedByUser = (id: string) => deletions.get(id)?.undone === false;

  /**
   * Süren görev yazmaları. Kuyruk su yazmalarıyla ortak olduğu için "boşaldı" (idle) görev yazmalarına göre hesaplanır:
   * son görev yazması bitince liste yeniden okunur, arkada su yazması kalsa da.
   */
  let active = 0;
  function counted<T>(request: Promise<{ value: T; idle: boolean }>): Promise<{ value: T; idle: boolean }> {
    active += 1;
    return request.then(({ value }) => {
      active -= 1;
      return { value, idle: active === 0 };
    });
  }

  /** İstek kuyrukta sırayla gider; fırlatan istek (ör. istemci kurulamadı) başarısız sonuca çevrilir. */
  function send<T>(request: () => Promise<MutationResult<T>>) {
    return counted(
      queue.run(async (): Promise<MutationResult<T>> => {
        try {
          return await request();
        } catch (error) {
          console.error("[tasks] mutation_threw", error instanceof Error ? error.message : "");
          return { ok: false, error: "" };
        }
      }),
    );
  }

  /** İyimser değişiklik: listelere hemen uygulanır ve sonucu gelene kadar her okumanın üstüne yeniden uygulanır. */
  function change(transform: ListTransform) {
    const entry = journal.track(transform);
    hooks.apply(transform);
    return entry;
  }

  /** Bağlı istek: kimlik çözülemiyorsa (oluşturma başarısız) sunucuya gitmez. */
  function withServerId<T>(id: string, request: (serverId: string) => Promise<MutationResult<T>>, skipped: T) {
    return () => {
      const serverId = ids.resolve(id);
      return serverId ? request(serverId) : Promise.resolve<MutationResult<T>>({ ok: true, data: skipped });
    };
  }

  /** Kalıcı kuyruktan gönderim (yeni kayıt ya da açılışta saklı kayıt). */
  function sendDurable<T>(target: TaskDurableApi, op: OutboxOp, request: () => Promise<SendResult<T>>, record?: OutboxRecord) {
    return counted(target.outbox.runDurable(op, request, { record }));
  }

  /** Kalıcı eklemenin isteği. Kimlik kuyruk ilerlemeden bağlanır: sıradaki bağlı istek çözümü hemen ardından okur. */
  function durableCreate(target: TaskDurableApi, id: string, values: TaskFormValues) {
    return async (): Promise<SendResult<string>> => {
      const result = await target.create(id, values);
      if (result.ok) ids.link(id, result.data);
      else if (result.kind === "permanent") ids.fail(id);
      return result;
    };
  }

  /** Kalıcı tamamlamanın isteği; görevin eklemesi başarısız olduysa gönderilmez (başarı sayılır). */
  function durableCompletion(target: TaskDurableApi, id: string, completed: boolean) {
    return (): Promise<SendResult<void>> => {
      const serverId = ids.resolve(id);
      return serverId ? target.setCompletion(serverId, completed) : Promise.resolve({ ok: true, data: undefined });
    };
  }

  function settleCreate(task: AppTask, pending: { settle(ok: boolean): void }, value: Outcome<string>, idle: boolean) {
    pending.settle(value.ok);
    if (!value.ok) hooks.apply(removeTask(task.id));
    hooks.settled({ ok: value.ok, idle });
    // Kullanıcı görevi bu arada sildiyse istenen son durum zaten oluşmuştur.
    return value.ok || removedByUser(task.id) ? OK : failureOf(value);
  }

  function create(values: TaskFormValues): { task: AppTask; settled: Settled } {
    // Tekrarlı ekleme internet ister ve ilk örneğin kimliğini sunucu üretir: geçici kimlikle, saklanmadan gider.
    const durableApi = values.recurrence ? undefined : durable;
    const task = buildOptimisticTask(values, durableApi ? createClientTaskId() : createId(), now().toISOString());
    const pending = change(upsertTask(task));
    const request = durableApi
      ? sendDurable(durableApi, { kind: "task.create", taskId: task.id, values }, durableCreate(durableApi, task.id, values))
      : send(async () => {
          const result = await api.create(values);
          if (result.ok) ids.link(task.id, result.data);
          else ids.fail(task.id);
          return result;
        });
    const settled = request.then(({ value, idle }) => settleCreate(task, pending, value, idle));
    return { task, settled };
  }

  function update(id: string, values: TaskFormValues): { settled: Settled } {
    const before = hooks.find(id);
    const next = before ? applyFormValues(before, values) : null;
    const pending = next ? change(upsertTask(next)) : null;
    const settled = send(withServerId(id, (serverId) => api.update(serverId, values), undefined)).then(
      ({ value, idle }) => {
        pending?.settle(value.ok);
        if (!value.ok && before && next && !removedByUser(id)) hooks.apply(revertFormFields(id, before, next));
        hooks.settled({ ok: value.ok, idle });
        return value.ok ? OK : failure(value.error);
      },
    );
    return { settled };
  }

  function toggle(task: AppTask): { settled: Settled } {
    const completing = task.status !== "done";
    const completedAt = completing ? now().toISOString() : undefined;
    const pending = change(patchTask(task.id, { status: completing ? "done" : "todo", completedAt }));
    // Geçici kimlikli (tekrarlı eklemesi süren) görevin tamamlaması saklanmaz: kimliği sayfa kapanınca çözülemez.
    const durableApi = isTempTaskId(task.id) ? undefined : durable;
    const request: Promise<{ value: Outcome<void>; idle: boolean }> = durableApi
      ? sendDurable(
          durableApi,
          { kind: "task.complete", taskId: task.id, completed: completing, completedAt: completedAt ?? null },
          durableCompletion(durableApi, task.id, completing),
        )
      : send(withServerId(task.id, (serverId) => api.setCompletion({ ...task, id: serverId }), undefined));
    const settled = request.then(({ value, idle }) => {
      pending.settle(value.ok);
      if (!value.ok) hooks.apply(patchTask(task.id, { status: task.status, completedAt: task.completedAt }));
      hooks.settled({ ok: value.ok, idle });
      return value.ok ? OK : failureOf(value);
    });
    return { settled };
  }

  /**
   * Cihazda saklı kaydı yeniden kuyruğa koyar (açılışta ya da "Gönderilemedi" listesinden "Tekrar dene"): iyimser
   * değişiklik yeniden kurulur, sonuç yazmanın kendi yolundan geçer. Hata bildirimi listededir; çağırana dönmez.
   */
  function replay(record: OutboxRecord) {
    if (!durable) return;
    const op = record.op;
    if (op.kind === "task.create") {
      const task = buildOptimisticTask(op.values, op.taskId, new Date(record.createdAt).toISOString());
      const pending = change(upsertTask(task));
      void sendDurable(durable, op, durableCreate(durable, op.taskId, op.values), record).then(({ value, idle }) =>
        settleCreate(task, pending, value, idle),
      );
      return;
    }
    if (op.kind === "task.complete") {
      const pending = change(
        patchTask(op.taskId, {
          status: op.completed ? "done" : "todo",
          completedAt: op.completed ? (op.completedAt ?? now().toISOString()) : undefined,
        }),
      );
      void sendDurable(durable, op, durableCompletion(durable, op.taskId, op.completed), record).then(({ value, idle }) => {
        pending.settle(value.ok);
        // Önceki tamamlanma zamanı bilinmez; kuyruk boşalınca liste sunucudan yeniden okunur.
        if (!value.ok) hooks.apply(patchTask(op.taskId, { status: op.completed ? "todo" : "done" }));
        hooks.settled({ ok: value.ok, idle });
      });
    }
  }

  /** Görev listede yoksa `task` null döner ve istek gitmez. */
  function remove(id: string): { task: AppTask | null; settled: Settled } {
    const task = hooks.find(id);
    if (!task) return { task: null, settled: Promise.resolve(failure("Silinecek görev bulunamadı.")) };

    const record: DeletionRecord = { undone: false };
    deletions.set(id, record);
    const pending = change(removeTask(id));
    const settled = send(async () => {
      const result = await withServerId(id, (serverId) => api.archive(serverId), "")();
      record.result = result;
      return result;
    }).then(({ value, idle }) => {
      pending.settle(value.ok);
      if (!value.ok && !record.undone) {
        deletions.delete(id);
        hooks.apply(upsertTask(task));
      }
      hooks.settled({ ok: value.ok, idle });
      // Silme başarısız ama kullanıcı zaten geri aldıysa görev yerindedir: istenen son durum.
      return value.ok || record.undone ? OK : failure(value.error);
    });
    return { task, settled };
  }

  function restore(task: AppTask): { settled: Settled } {
    const record = deletions.get(task.id);
    if (record) record.undone = true;
    const pending = change(upsertTask(task));
    const settled = send(async (): Promise<MutationResult<string>> => {
      // Kuyruk sıralı: silme isteği bitmiştir. Arşivleme başarısız olduysa görev sunucuda hiç silinmedi.
      if (record?.result && !record.result.ok) return { ok: true, data: "" };
      return withServerId(task.id, (serverId) => api.restore({ ...task, id: serverId }), "")();
    }).then(({ value, idle }) => {
      pending.settle(value.ok);
      if (deletions.get(task.id) === record) deletions.delete(task.id);
      if (!value.ok) hooks.apply(removeTask(task.id));
      hooks.settled({ ok: value.ok, idle });
      return value.ok ? OK : failure(value.error);
    });
    return { settled };
  }

  /**
   * Tekrarı durdurur. İyimser değildir: kaldırılacak örnekleri (dokunulmamışlar) yalnız sunucu bilir. Onaydan sonra
   * kuralın örnekleri durmuş işaretlenir, yarından itibaren açık örnekler listeden kalkar; değişiklik günlüğe girer
   * (havadaki okuma onları geri getirmez) ve kuyruk boşalınca liste yeniden okunur.
   */
  function stopRecurrence(recurrenceId: string, todayKey: string): { settled: Promise<MutationResult<number>> } {
    const settled = send(() => api.stopRecurrence(recurrenceId)).then(({ value, idle }) => {
      if (value.ok) change(endRecurrence(recurrenceId, todayKey)).settle(true);
      hooks.settled({ ok: value.ok, idle });
      return value;
    });
    return { settled };
  }

  /** Kuralı günceller. İyimser değildir (hangi örneklerin değişeceğini sunucu bilir); sonuç liste okumasıyla gelir. */
  function updateRecurrence(recurrenceId: string, values: TaskFormValues): { settled: Settled } {
    const settled = send(() => api.updateRecurrence(recurrenceId, values)).then(({ value, idle }) => {
      hooks.settled({ ok: value.ok, idle });
      return value.ok ? OK : failure(value.error);
    });
    return { settled };
  }

  return { create, update, toggle, remove, restore, stopRecurrence, updateRecurrence, replay };
}
