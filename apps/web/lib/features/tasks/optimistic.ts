import { normalizeRecurrenceRule, normalizeTaskCategory, type TaskDateKey } from "@lumimate/shared";
import { getTaskScope } from "@/lib/features/tasks/mappers";
import { sortTasksByTime } from "@/lib/features/tasks/selectors";
import type { AppTask, TaskFormValues, TaskPriority } from "@/lib/features/tasks/types";

// İyimser görev yazmalarının saf parçaları: listeye uygulanan dönüşümler, form değerinden görev üretme ve geçici
// (istemci) kimliklerin sunucu kimliğine eşlenmesi. React'ten bağımsızdır; birim testlidir.

/** Bir listenin kapsadığı tarih aralığı (null: henüz bilinmiyor). */
export type TaskListRange = { from: string; to: string } | null;

/** İyimser değişiklik: listeyi ve aralığını alır, yeni listeyi döner (değişiklik yoksa aynı dizi). */
export type ListTransform = (tasks: AppTask[], range: TaskListRange) => AppTask[];

const TEMP_PREFIX = "tmp-";
let tempSequence = 0;

/** Sunucu cevabı gelene kadar görevin kimliği. crypto.randomUUID güvenli olmayan bağlamda (LAN IP) yoktur. */
export function createTempTaskId(): string {
  tempSequence += 1;
  return `${TEMP_PREFIX}${Date.now().toString(36)}-${tempSequence.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function isTempTaskId(id: string): boolean {
  return id.startsWith(TEMP_PREFIX);
}

/** Sunucunun XP kuralıyla aynı (create/update_task_with_label): acil 30, yüksek 20, diğerleri 10. */
export function xpRewardForPriority(priority: TaskPriority): number {
  return priority === "urgent" ? 30 : priority === "high" ? 20 : 10;
}

type FormFields = Pick<
  AppTask,
  | "title"
  | "description"
  | "category"
  | "color"
  | "scope"
  | "priority"
  | "dueDate"
  | "startTime"
  | "endTime"
  | "hasEndTime"
  | "xpReward"
>;

/** Form değerlerinin görevdeki karşılığı. Boş başlangıç/bitiş, mapper'ın null kayıt için yazdığı varsayılanı alır. */
function formFields(values: TaskFormValues): FormFields {
  const category = normalizeTaskCategory(values.category);
  return {
    title: values.title,
    description: values.description,
    category,
    color: values.color,
    scope: getTaskScope(category),
    priority: values.priority,
    dueDate: values.dueDate as TaskDateKey,
    startTime: values.startTime || "09:00",
    endTime: values.endTime || "10:00",
    hasEndTime: Boolean(values.endTime),
    xpReward: xpRewardForPriority(values.priority),
  };
}

/**
 * Yeni görevin sunucu cevabından önceki hâli. Tekrarlı oluşturmada bu, ilk örnektir (`dueDate` ilk örneğin günü);
 * kural kimliği sunucu cevabından sonraki okumayla gelir, o zamana kadar null'dır.
 */
export function buildOptimisticTask(values: TaskFormValues, id: string, createdAt: string): AppTask {
  const task: AppTask = { id, ...formFields(values), status: "todo", createdAt, completedAt: undefined };
  if (!values.recurrence) return task;
  return {
    ...task,
    recurrence: {
      ...normalizeRecurrenceRule(values.recurrence),
      id: null,
      active: true,
      occurrenceDate: task.dueDate,
    },
  };
}

/**
 * Tekrar durduruldu (sunucu onayından sonra uygulanır): kuralın örnekleri durmuş olarak işaretlenir; yarından itibaren
 * açık ve ertelenmemiş örnekler listeden kalkar. Sunucu yalnız dokunulmamış örnekleri kaldırır; elle düzenlenmiş bir
 * gelecek örnek varsa sonraki okuma onu geri getirir.
 */
export function endRecurrence(recurrenceId: string, todayKey: string): ListTransform {
  return (tasks) => {
    if (!tasks.some((task) => task.recurrence?.id === recurrenceId)) return tasks;
    return tasks.flatMap((task) => {
      const recurrence = task.recurrence;
      if (!recurrence || recurrence.id !== recurrenceId) return [task];
      const removable =
        task.status === "todo" && task.dueDate > todayKey && recurrence.occurrenceDate === task.dueDate;
      return removable ? [] : [{ ...task, recurrence: { ...recurrence, active: false } }];
    });
  };
}

/** Düzenlenen görevin yeni hâli; durum, oluşturulma ve tamamlanma bilgisi korunur. */
export function applyFormValues(task: AppTask, values: TaskFormValues): AppTask {
  return { ...task, ...formFields(values) };
}

/** Görevin formla değişebilen alanları (geri alma bunları eski hâline döndürür, durumu korur). */
export function pickFormFields(task: AppTask): FormFields {
  return {
    title: task.title,
    description: task.description,
    category: task.category,
    color: task.color,
    scope: task.scope,
    priority: task.priority,
    dueDate: task.dueDate,
    startTime: task.startTime,
    endTime: task.endTime,
    hasEndTime: task.hasEndTime,
    xpReward: task.xpReward,
  };
}

function inRange(range: TaskListRange, dateKey: string): boolean {
  return range !== null && range.from <= dateKey && dateKey <= range.to;
}

/** Görev listenin aralığındaysa eklenir ya da yerini alır, değilse (ör. aralık dışına ertelendi) listeden çıkar. */
export function upsertTask(task: AppTask): ListTransform {
  return (tasks, range) => {
    const without = tasks.filter((item) => item.id !== task.id);
    if (!inRange(range, task.dueDate)) return without.length === tasks.length ? tasks : without;
    return sortTasksByTime([...without, task]);
  };
}

export function removeTask(id: string): ListTransform {
  return (tasks) => {
    const without = tasks.filter((item) => item.id !== id);
    return without.length === tasks.length ? tasks : without;
  };
}

/** Listede varsa görevin bazı alanlarını değiştirir (yoksa eklemez). */
export function patchTask(id: string, patch: Partial<AppTask>): ListTransform {
  return (tasks) => {
    if (!tasks.some((item) => item.id === id)) return tasks;
    return tasks.map((item) => (item.id === id ? { ...item, ...patch } : item));
  };
}

/**
 * Düzenlemeyi geri alır: görevin form alanları düzenlemeden önceki hâline döner, durumu (bu arada tamamlandıysa) korunur.
 * Görev düzenlemeyle aralık dışına çıktıysa `fallback` (düzenlenmiş hâli) temel alınır ve görev listeye geri gelir.
 */
export function revertFormFields(id: string, before: AppTask, fallback: AppTask): ListTransform {
  return (tasks, range) => {
    const current = tasks.find((item) => item.id === id) ?? fallback;
    return upsertTask({ ...current, ...pickFormFields(before) })(tasks, range);
  };
}

/**
 * İyimser değişiklik günlüğü. Okuma (aralık değişimi, yenileme) iyimser durumu ezmesin diye havadaki okuma atılmaz;
 * sunucudan gelen listeye günlükteki değişiklikler yeniden uygulanır (`apply`). Bir değişiklik sonucu gelene kadar ve
 * başarıdaysa, sonuçtan sonra başlayan ilk okuma onu içerene kadar günlükte kalır (`commit`); başarısız değişiklik
 * hemen çıkar (sunucu listesi zaten eski hâlidir). Dönüşümler kimliğe göre çalıştığı için tekrar uygulanabilir.
 */
export type OptimisticJournal = {
  /** Değişikliği günlüğe ekler; `settle` sonucu bildirir. */
  track(transform: ListTransform): { settle(ok: boolean): void };
  /** Okuma başlarken çağrılır; dönen kimlik okuma bitince `commit`'e verilir. */
  startRead(): number;
  /** Sunucudan okunan listeye günlükteki değişiklikleri sırayla uygular. */
  apply(tasks: AppTask[], range: TaskListRange): AppTask[];
  /** Okuma başarılı: bu okuma başlamadan önce sonuçlanmış (sunucunun listesinde olan) değişiklikler günlükten çıkar. */
  commit(readId: number): void;
  readonly size: number;
};

export function createOptimisticJournal(): OptimisticJournal {
  type Entry = { transform: ListTransform; settledAtRead: number | null };
  let entries: Entry[] = [];
  let reads = 0;

  return {
    track(transform) {
      const entry: Entry = { transform, settledAtRead: null };
      entries.push(entry);
      return {
        settle(ok) {
          if (!ok) entries = entries.filter((item) => item !== entry);
          // Sonuç geldiğinde başlamış son okuma bu değişikliği içermeyebilir; ondan sonra başlayan okuma içerir.
          else entry.settledAtRead = reads;
        },
      };
    },
    startRead() {
      reads += 1;
      return reads;
    },
    apply(tasks, range) {
      return entries.reduce((list, entry) => entry.transform(list, range), tasks);
    },
    commit(readId) {
      entries = entries.filter((entry) => entry.settledAtRead === null || entry.settledAtRead >= readId);
    },
    get size() {
      return entries.length;
    },
  };
}

/**
 * Geçici kimlik kaydı. Görev listede ilk kimliğiyle kalır (açık panel, liste anahtarı ve "Geri al" kapanmaz); sunucuya
 * giden her istek kimliği `resolve` ile çevirir, sunucudan okunan liste `toClient` ile istemci kimliğine döner.
 */
export type TaskIdRegistry = {
  /**
   * Oluşturma başarılı: geçici kimlik artık bu sunucu kimliğini temsil eder. Kalıcı kuyruktaki eklemede kimliği istemci
   * üretir (UUID) ve sunucu aynısını döner; eşleme kimliğin kendisidir.
   */
  link(clientId: string, serverId: string): void;
  /** Oluşturma başarısız: bu kimliğe bağlı sonraki istekler sunucuya gitmez. */
  fail(clientId: string): void;
  /** Sunucu kimliği; oluşturması başarısız ya da henüz bilinmeyen geçici kimlikte null. */
  resolve(id: string): string | null;
  toClient(tasks: AppTask[]): AppTask[];
};

export function createTaskIdRegistry(): TaskIdRegistry {
  const serverIds = new Map<string, string>();
  const clientIds = new Map<string, string>();
  const failed = new Set<string>();

  return {
    link(clientId, serverId) {
      // "Gönderilemedi" listesinden yeniden denenen ekleme başarılı olabilir: önceki başarısızlık kalkar.
      failed.delete(clientId);
      serverIds.set(clientId, serverId);
      clientIds.set(serverId, clientId);
    },
    fail(clientId) {
      failed.add(clientId);
    },
    resolve(id) {
      if (failed.has(id)) return null;
      return serverIds.get(id) ?? (isTempTaskId(id) ? null : id);
    },
    toClient(tasks) {
      if (clientIds.size === 0 || !tasks.some((task) => clientIds.has(task.id))) return tasks;
      return tasks.map((task) => {
        const clientId = clientIds.get(task.id);
        return clientId ? { ...task, id: clientId } : task;
      });
    },
  };
}
