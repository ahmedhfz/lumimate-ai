import { toPlainText, truncateText } from "../google-calendar/sanitize.ts";
import type { GoogleTask, TaskList } from "./client.ts";

/**
 * Google görevinin başlığı/notu ve liste adı güvenilmeyen içeriktir (paylaşılan listeler, başka uygulamaların yazdığı
 * görevler; yönerge taklidi içerebilir). Modele yalnız buradaki dar ve temiz görünüm gider; kurallar takvimle aynıdır
 * (`google-calendar/sanitize.ts`): bağlantılar `[bağlantı]`, e-postalar `[e-posta]` olur, görünmez/kontrol karakterleri
 * atılır, metin kısaltılır ve toplam boyut tavanlıdır. Temizleme yönerge enjeksiyonunu tek başına önlemez; araç katmanı
 * sonucu "harici veri" zarfıyla verir ve her yazma onay kartı ister.
 */

export const TASK_MODEL_LIMITS = { title: 200, notes: 300, listName: 100 } as const;
export const TASKS_MODEL_MAX_CHARS = 6000;
const COMPACT_NOTES_LENGTH = 80;

export type ModelTask = {
  title: string;
  notes?: string;
  /** Bitiş günü `YYYY-MM-DD`. */
  due?: string;
  done: boolean;
  subtask?: true;
};

/** Liste adının model görünümü; yalnız bağlantı/e-postadan oluşuyorsa "Görev listesi". */
export function toModelTaskListName(list: Pick<TaskList, "title">): string {
  const name = toPlainText(list.title, { redactLinks: true, maxLength: TASK_MODEL_LIMITS.listName });
  const meaningful = name.replace(/\[(?:e-posta|bağlantı)\]/g, "").replace(/[\s.,;:()-]/g, "");
  return meaningful.length > 0 ? name : "Görev listesi";
}

/** Tek görevin modele verilecek güvenli görünümü. */
export function toModelTask(task: GoogleTask): ModelTask {
  const title = toPlainText(task.title, { redactLinks: true, maxLength: TASK_MODEL_LIMITS.title });
  const notes = toPlainText(task.notes, { multiline: true, redactLinks: true, maxLength: TASK_MODEL_LIMITS.notes });
  const model: ModelTask = { title: title || "(başlıksız)", done: task.status === "completed" };
  if (notes) model.notes = notes;
  if (task.due) model.due = task.due;
  if (task.parent) model.subtask = true;
  return model;
}

/** Listeyi boyut tavanına sığdırır: önce notlar kısalır, sonra sondan kırpılır. */
export function fitModelTasks<T extends ModelTask>(
  models: T[],
  maxChars: number = TASKS_MODEL_MAX_CHARS,
): { tasks: T[]; truncated: boolean; notesShortened: boolean } {
  if (JSON.stringify(models).length <= maxChars) return { tasks: models, truncated: false, notesShortened: false };

  let notesShortened = false;
  const compact = models.map((model) => {
    if (!model.notes || Array.from(model.notes).length <= COMPACT_NOTES_LENGTH) return model;
    notesShortened = true;
    return { ...model, notes: truncateText(model.notes, COMPACT_NOTES_LENGTH) };
  });

  const kept: T[] = [];
  let size = 2; // "[]"
  for (const model of compact) {
    const length = JSON.stringify(model).length + (kept.length > 0 ? 1 : 0);
    if (size + length > maxChars) break;
    kept.push(model);
    size += length;
  }
  return { tasks: kept, truncated: kept.length < compact.length, notesShortened };
}
