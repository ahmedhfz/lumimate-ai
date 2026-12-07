import type {
  TaskCategory,
  TaskColor,
  TaskDateKey,
  TaskPriority,
  TaskRecurrenceRule,
  TaskStatus,
} from "@lumimate/shared";

export type { TaskCategory, TaskColor, TaskDateKey, TaskPriority, TaskStatus } from "@lumimate/shared";
export type { IsoWeekday, TaskRecurrenceKind, TaskRecurrenceRule } from "@lumimate/shared";
export type TaskScope = "task" | "routine" | "personal" | "health";

/** Tekrarlayan görev örneğinin kural özeti (liste RPC'sinden ya da iyimser oluşturmadan). */
export type TaskRecurrenceInfo = TaskRecurrenceRule & {
  /** Kuralın kimliği; iyimser (sunucu cevabı gelmemiş) görevde null. */
  id: string | null;
  /** Kural durdurulmadıysa true. */
  active: boolean;
  /** Örneğin kuraldaki günü; görev ertelenince `dueDate`'ten farklıdır. */
  occurrenceDate: TaskDateKey | null;
};

export type AppTask = {
  id: string;
  title: string;
  description: string;
  category: TaskCategory;
  color: TaskColor;
  scope: TaskScope;
  priority: TaskPriority;
  dueDate: TaskDateKey;
  startTime: string;
  endTime: string;
  /**
   * Kayıtta bitiş saati var mı (tasks.end_time null değil). false iken `endTime` yalnız varsayılan değerdir
   * (mapper "10:00" yazar); saat aralığı ve süre gösteren ekranlar bitişi yazmamalı. Eski/iyimser nesnelerde
   * tanımsız olabilir: tanımsız = bitiş var kabul edilir.
   */
  hasEndTime?: boolean;
  status: TaskStatus;
  createdAt: string;
  completedAt?: string;
  xpReward: number;
  /** Tekrarlayan görevin örneğiyse kural özeti; normal görevde yoktur. */
  recurrence?: TaskRecurrenceInfo;
};

export type TaskFormValues = Omit<
  AppTask,
  "id" | "createdAt" | "completedAt" | "status" | "scope" | "xpReward" | "dueDate" | "recurrence"
> & {
  dueDate: string;
  status?: TaskStatus;
  scope?: TaskScope;
  /**
   * Yalnız yeni görevde (ve kural düzenlemede): verilirse görev tekrarlayan olarak oluşturulur, `dueDate` ilk
   * örneğin günüdür. Var olan örneğin düzenlenmesi (yalnız bu görev) bu alanı taşımaz.
   */
  recurrence?: TaskRecurrenceRule | null;
  /**
   * Görev bildiriminin zamanı (başlangıçtan kaç dakika önce; 0 = saatinde). Yalnız formda değiştirildiyse taşınır:
   * tanımsız = dokunma, null = üst düzeyin seçimine (tekrarın ya da Ayarlar'daki genel ayarın) dön. Görev yazıldıktan
   * sonra ayrı RPC ile kaydedilir (set_task_reminder_lead / set_recurrence_reminder_lead).
   */
  reminderLead?: number | null;
};

/** Kuralı düzenleme formunun kaynağı (public.task_recurrences satırı). */
export type TaskRecurrenceTemplate = {
  id: string;
  startsOn: TaskDateKey;
  active: boolean;
  rule: TaskRecurrenceRule;
  /** Şablon alanları form değeri olarak; `dueDate` kuralın başlangıç günüdür. */
  values: TaskFormValues;
};
