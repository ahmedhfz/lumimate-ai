import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@lumimate/shared";
import { isTaskLeadMinutes, taskLeadLabel, type TaskLeadMinutes } from "./preferences.ts";

// Görev formundaki "Bildirim" seçimi: görevin bildirimi başlangıçtan kaç dakika önce gelsin. Öncelik: görevin kendi
// seçimi → tekrarın seçimi → Ayarlar'daki genel seçim. Form yalnız kullanıcı değiştirirse yazar; üst düzeyle aynı
// seçim "üst düzeyi izle" (null) olarak kaydedilir, böylece genel ayar değişince görev de değişir.

/** Formun neyi düzenlediği: yeni görev, var olan görev (tekrarlı örnekte yalnız bu görev) ya da tekrarın kuralı. */
export type TaskReminderTarget =
  | { kind: "new" }
  | { kind: "task"; taskId: string }
  | { kind: "recurrence"; recurrenceId: string };

export type TaskReminderContext = {
  /** Görev bildirimleri açık ve hesapta en az bir cihaz kayıtlı; değilse bölüm gösterilmez. */
  active: boolean;
  defaultLead: TaskLeadMinutes;
  taskLead: TaskLeadMinutes | null;
  seriesLead: TaskLeadMinutes | null;
};

type ContextRow = Database["public"]["Functions"]["get_task_reminder_settings"]["Returns"][number];

function leadOrNull(value: unknown): TaskLeadMinutes | null {
  return isTaskLeadMinutes(value) ? value : null;
}

export function mapTaskReminderRow(row: ContextRow | null | undefined): TaskReminderContext | null {
  if (!row) return null;
  return {
    active: row.active === true,
    defaultLead: leadOrNull(row.default_lead) ?? 0,
    taskLead: leadOrNull(row.task_lead),
    seriesLead: leadOrNull(row.series_lead),
  };
}

/** Bağlamı okur; ağ ya da yetki hatasında null (bölüm gizli kalır, form çalışmaya devam eder). */
export async function fetchTaskReminderContext(
  supabase: SupabaseClient<Database>,
  target: TaskReminderTarget,
): Promise<TaskReminderContext | null> {
  const { data, error } = await supabase.rpc("get_task_reminder_settings", {
    p_task_id: target.kind === "task" ? target.taskId : null,
    p_recurrence_id: target.kind === "recurrence" ? target.recurrenceId : null,
  });
  if (error) return null;
  return mapTaskReminderRow(Array.isArray(data) ? data[0] : null);
}

/**
 * Seçim yapılmazsa geçerli olan zaman. Var olan görevde tekrarın seçimi (varsa), yoksa genel ayar. Yeni görev ve kural
 * düzenlemede genel ayar (yeni tekrarlı görevde seçim tekrara yazılır).
 */
export function inheritedLead(context: TaskReminderContext, target: TaskReminderTarget): TaskLeadMinutes {
  return target.kind === "task" ? (context.seriesLead ?? context.defaultLead) : context.defaultLead;
}

/** Kayıtlı kendi seçimi (formda değiştirilmeden önce). */
export function storedOwnLead(context: TaskReminderContext, target: TaskReminderTarget): TaskLeadMinutes | null {
  if (target.kind === "task") return context.taskLead;
  if (target.kind === "recurrence") return context.seriesLead;
  return null;
}

/** Formdaki değer (tanımsız = değişmedi, null = üst düzey) → ekranda seçili görünen zaman. */
export function shownLead(
  context: TaskReminderContext,
  target: TaskReminderTarget,
  formValue: number | null | undefined,
): TaskLeadMinutes {
  const own = formValue === undefined ? storedOwnLead(context, target) : leadOrNull(formValue);
  return own ?? inheritedLead(context, target);
}

/** Seçilen zaman → formun kaydedeceği değer: üst düzeyle aynıysa null (üst düzeyi izle). */
export function leadChoiceValue(
  context: TaskReminderContext,
  target: TaskReminderTarget,
  choice: TaskLeadMinutes,
): TaskLeadMinutes | null {
  return choice === inheritedLead(context, target) ? null : choice;
}

/** Seçimin altındaki kısa açıklama. */
export function taskReminderHint(
  context: TaskReminderContext,
  target: TaskReminderTarget,
  formValue: number | null | undefined,
  series: boolean,
): string {
  const own = formValue === undefined ? storedOwnLead(context, target) : leadOrNull(formValue);
  const general = `Genel ayar: ${taskLeadLabel(context.defaultLead).toLocaleLowerCase("tr")}`;
  if (own !== null) return `${series ? "Bu tekrara" : "Bu göreve"} özel. ${general}.`;
  if (target.kind === "task" && context.seriesLead !== null) return "Tekrarın seçimi.";
  return `${general} (Ayarlar > Bildirimler).`;
}
