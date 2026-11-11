import type { MutationResult } from "@lumimate/shared";
import type { SerialQueue } from "@/lib/features/tasks/mutation-queue";
import {
  applyFormValues,
  buildOptimisticTask,
  createTempTaskId,
  endRecurrence,
  patchTask,
  removeTask,
  revertFormFields,
  upsertTask,
  type ListTransform,
  type OptimisticJournal,
  type TaskIdRegistry,
} from "@/lib/features/tasks/optimistic";
import type { AppTask, TaskFormValues } from "@/lib/features/tasks/types";

// İyimser görev yazmaları (React'ten bağımsız, birim testli). Her işlem değişikliği listeye hemen uygular, isteği sıra
// kuyruğuna koyar ve sunucu cevabını `settled` ile verir; hata olursa yalnız kendi değişikliğini geri alır (araya giren
// başka işlemlerin iyimser hâli korunur). Kuyruk boşalınca kanca listeyi sunucudan yeniden okur ve son durum kesinleşir.
// Bu arada gelen okumalar (aralık değişimi) atılmaz: değişiklik günlüğü (OptimisticJournal) onların üstüne uygulanır.
//
// Geçici kimlik: yeni görev sunucu cevabından önce `tmp-…` kimliğiyle listeye girer. Kullanıcı bu arada onu tamamlar
// ya da silerse istek kuyrukta oluşturmanın ardından gider ve kimlik o anda çözülür (TaskIdRegistry). Oluşturma
// başarısızsa bağlı istekler sunucuya gitmez ve başarı sayılır: görev zaten geri alınmıştır, hatayı oluşturma anlatır.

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
  /** Her sunucu cevabından sonra (geri alma uygulandıktan sonra): idle = kuyrukta başka iş kalmadı. */
  settled(info: { ok: boolean; idle: boolean }): void;
};

export type TaskMutationController = ReturnType<typeof createTaskMutationController>;

type Settled = Promise<MutationResult<void>>;

type DeletionRecord = {
  /** "Geri al" basıldı (silme sunucuda bitmemiş olabilir). */
  undone: boolean;
  /** Arşivleme isteğinin sonucu (istek bitince yazılır; geri yükleme kuyrukta ondan sonra çalışır). */
  result?: MutationResult<string>;
};

const OK: MutationResult<void> = { ok: true, data: undefined };

function failure(error: string): MutationResult<void> {
  return { ok: false, error };
}

export function createTaskMutationController({
  queue,
  api,
  ids,
  journal,
  hooks,
  now = () => new Date(),
  createId = createTempTaskId,
}: {
  queue: SerialQueue;
  api: TaskMutationApi;
  ids: TaskIdRegistry;
  /** Okumalar iyimser durumu ezmesin: sunucu listesine bekleyen değişiklikler yeniden uygulanır. */
  journal: OptimisticJournal;
  hooks: TaskMutationHooks;
  now?: () => Date;
  createId?: () => string;
}) {
  const deletions = new Map<string, DeletionRecord>();

  /** Kullanıcı görevi sildi ve geri almadı: görevin geri gelmesi (ör. başarısız düzenlemenin geri alınması) istenmez. */
  const removedByUser = (id: string) => deletions.get(id)?.undone === false;

  /** İstek kuyrukta sırayla gider; fırlatan istek (ör. istemci kurulamadı) başarısız sonuca çevrilir. */
  async function send<T>(request: () => Promise<MutationResult<T>>) {
    return queue.run(async (): Promise<MutationResult<T>> => {
      try {
        return await request();
      } catch (error) {
        console.error("[tasks] mutation_threw", error instanceof Error ? error.message : "");
        return { ok: false, error: "" };
      }
    });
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

  function create(values: TaskFormValues): { task: AppTask; settled: Settled } {
    const task = buildOptimisticTask(values, createId(), now().toISOString());
    const pending = change(upsertTask(task));
    const settled = send(async () => {
      const result = await api.create(values);
      // Kimlik kuyruk ilerlemeden bağlanır: sıradaki bağlı istek (tamamla, sil) çözümü hemen ardından okur.
      if (result.ok) ids.link(task.id, result.data);
      else ids.fail(task.id);
      return result;
    }).then(({ value, idle }) => {
      pending.settle(value.ok);
      if (!value.ok) hooks.apply(removeTask(task.id));
      hooks.settled({ ok: value.ok, idle });
      // Kullanıcı görevi bu arada sildiyse istenen son durum zaten oluşmuştur.
      return value.ok || removedByUser(task.id) ? OK : failure(value.error);
    });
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
    const pending = change(
      patchTask(task.id, {
        status: completing ? "done" : "todo",
        completedAt: completing ? now().toISOString() : undefined,
      }),
    );
    const settled = send(
      withServerId(task.id, (serverId) => api.setCompletion({ ...task, id: serverId }), undefined),
    ).then(({ value, idle }) => {
      pending.settle(value.ok);
      if (!value.ok) hooks.apply(patchTask(task.id, { status: task.status, completedAt: task.completedAt }));
      hooks.settled({ ok: value.ok, idle });
      return value.ok ? OK : failure(value.error);
    });
    return { settled };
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

  return { create, update, toggle, remove, restore, stopRecurrence, updateRecurrence };
}
