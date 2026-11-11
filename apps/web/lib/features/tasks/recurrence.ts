import {
  ISO_WEEKDAYS,
  dayOfMonth,
  firstRecurrenceDate,
  isTaskDateKey,
  isoWeekdayOf,
  normalizeRecurrenceRule,
  type IsoWeekday,
  type TaskDateKey,
  type TaskRecurrenceKind,
  type TaskRecurrenceRule,
} from "@lumimate/shared";
import { dativeDayLabel, relativeDayLabel, shortDateLabel } from "@/components/tasks/task-visuals";
import type { TaskFormValues } from "@/lib/features/tasks/types";

// Tekrarlayan görevin arayüz metinleri ve form yardımcıları (saf, birim testli). Eşleşme kuralı @lumimate/shared'dadır.

/** Formdaki tekrar seçimi: "none" tekrarlamaz. */
export type RecurrenceChoice = "none" | TaskRecurrenceKind;

export const recurrenceChoiceOptions: { value: RecurrenceChoice; label: string }[] = [
  { value: "none", label: "Tekrarlamaz" },
  { value: "daily", label: "Her gün" },
  { value: "weekdays", label: "Hafta içi" },
  { value: "weekly", label: "Seçili günler" },
  { value: "monthly", label: "Her ay" },
];

export const weekdayShortLabels: Record<IsoWeekday, string> = {
  1: "Pzt",
  2: "Sal",
  3: "Çar",
  4: "Per",
  5: "Cum",
  6: "Cmt",
  7: "Paz",
};

export const weekdayLongLabels: Record<IsoWeekday, string> = {
  1: "Pazartesi",
  2: "Salı",
  3: "Çarşamba",
  4: "Perşembe",
  5: "Cuma",
  6: "Cumartesi",
  7: "Pazar",
};

// Sayıdan sonra gelen iyelik eki ("15’i", "6’sı", "10’u"): son okunan sözcüğe göre (bir, iki, üç … on, yirmi, otuz).
const unitSuffix = ["", "i", "si", "ü", "ü", "i", "sı", "si", "i", "u"];
const tensSuffix: Record<number, string> = { 1: "u", 2: "si", 3: "u" };

/** "15’i", "6’sı", "20’si", "31’i" (ayın günü için 1–31). */
export function monthDayOrdinal(day: number): string {
  const suffix = day % 10 === 0 ? (tensSuffix[day / 10] ?? "i") : unitSuffix[day % 10];
  return `${day}’${suffix}`;
}

function sameDays(left: readonly number[], right: readonly number[]) {
  return left.length === right.length && left.every((day, index) => day === right[index]);
}

/**
 * Kuralın okunur özeti: "Her gün", "Hafta içi", "Hafta sonu", "Her pazartesi", "Pzt, Çar, Cum", "Her ayın 15’i".
 * Seçili günler bir türe denk geliyorsa o türün adı yazılır (bütün günler "Her gün", Pzt–Cum "Hafta içi").
 */
export function recurrenceSummary(rule: TaskRecurrenceRule): string {
  const clean = normalizeRecurrenceRule(rule);
  switch (clean.kind) {
    case "daily":
      return "Her gün";
    case "weekdays":
      return "Hafta içi";
    case "monthly":
      return clean.monthDay ? `Her ayın ${monthDayOrdinal(clean.monthDay)}` : "Her ay";
    case "weekly": {
      const days = clean.weekdays;
      if (sameDays(days, ISO_WEEKDAYS)) return "Her gün";
      if (sameDays(days, [1, 2, 3, 4, 5])) return "Hafta içi";
      if (sameDays(days, [6, 7])) return "Hafta sonu";
      if (days.length === 1) return `Her ${weekdayLongLabels[days[0]].toLocaleLowerCase("tr")}`;
      return days.map((day) => weekdayShortLabels[day]).join(", ");
    }
    default:
      return "Tekrarlı";
  }
}

/** Özet + bitiş: "Her gün · 30 Kasım’a kadar". Durmuş kuralda "· durduruldu" eklenir. */
export function recurrenceDetailLabel(
  rule: TaskRecurrenceRule,
  todayKey: string,
  options: { active?: boolean } = {},
): string {
  const parts = [recurrenceSummary(rule)];
  if (options.active === false) parts.push("durduruldu");
  else if (rule.endsOn) parts.push(`${dativeDayLabel(rule.endsOn, todayKey)} kadar`);
  return parts.join(" · ");
}

/** Ayda olmayan gün (29–31) seçildiyse kullanıcıya söylenecek not. */
export function monthEndNote(monthDay: number | null): string | null {
  return monthDay !== null && monthDay >= 29 ? "Kısa aylarda ayın son günü" : null;
}

export function recurrenceChoiceOf(rule: TaskRecurrenceRule | null | undefined): RecurrenceChoice {
  return rule ? rule.kind : "none";
}

/**
 * Seçim değişince yeni kural. Seçili günler varsayılanı bağlam gününün hafta günüdür, aylık gün bağlam gününün ayın
 * günüdür; bitiş tarihi türler arasında korunur.
 */
export function ruleForChoice(
  choice: RecurrenceChoice,
  current: TaskRecurrenceRule | null | undefined,
  anchorDate: TaskDateKey,
): TaskRecurrenceRule | null {
  if (choice === "none") return null;
  const endsOn = current?.endsOn ?? null;
  if (choice === "weekly") {
    const weekdays = current?.kind === "weekly" && current.weekdays.length > 0 ? current.weekdays : [isoWeekdayOf(anchorDate)];
    return { kind: "weekly", weekdays, monthDay: null, endsOn };
  }
  if (choice === "monthly") {
    const monthDay = current?.kind === "monthly" && current.monthDay ? current.monthDay : dayOfMonth(anchorDate);
    return { kind: "monthly", weekdays: [], monthDay, endsOn };
  }
  return { kind: choice, weekdays: [], monthDay: null, endsOn };
}

/** Seçili günlere günü ekler ya da çıkarır (sıralı kalır). */
export function toggleRecurrenceWeekday(rule: TaskRecurrenceRule, day: IsoWeekday): TaskRecurrenceRule {
  const weekdays = rule.weekdays.includes(day) ? rule.weekdays.filter((item) => item !== day) : [...rule.weekdays, day];
  return normalizeRecurrenceRule({ ...rule, weekdays });
}

/**
 * Yeni tekrarlı görevin kaydedilecek kuralı ve ilk örnek günü. Aylık kuralda ayın günü seçili başlangıç gününden
 * gelir; başlangıç bugünden önceyse üretim bugünden başlar (sunucu da öyle yapar). İlk gün yoksa (bitiş tarihi ilk
 * örnekten önce ya da hiç gün seçilmedi) `firstDate` null'dır.
 */
export function plannedRecurrence(
  rule: TaskRecurrenceRule,
  startDate: string,
  todayKey: string,
): { rule: TaskRecurrenceRule; firstDate: TaskDateKey | null } {
  if (!isTaskDateKey(startDate) || !isTaskDateKey(todayKey)) {
    return { rule: normalizeRecurrenceRule(rule), firstDate: null };
  }
  const clean = normalizeRecurrenceRule(
    rule.kind === "monthly" ? { ...rule, monthDay: dayOfMonth(startDate) } : rule,
  );
  const from = startDate < todayKey ? todayKey : startDate;
  if (clean.endsOn && clean.endsOn < from) return { rule: clean, firstDate: null };
  return { rule: clean, firstDate: firstRecurrenceDate(clean, from) };
}

/** Satır ve detaydaki ekran okuyucu eki ("…, tekrarlayan"). */
export function recurrenceA11yLabel(task: { recurrence?: unknown }): string {
  return task.recurrence ? ", tekrarlayan" : "";
}

/** Tekrarlı görevin örneği düzenlenirken formun üstündeki not. */
export const SINGLE_OCCURRENCE_NOTICE = "Yalnız bu görev değişir; tekrarın diğer günleri aynı kalır.";

/** Kural düzenlenirken formun üstündeki not (sunucunun güncelleme kuralı: update_task_recurrence). */
export const RULE_EDIT_NOTICE =
  "Bugünden itibaren dokunmadığın görevler güncellenir. Tamamlanan ve tek tek değiştirdiğin görevler aynı kalır.";

/**
 * Görev panelinin kaydetme toast'ı: "Görev eklendi" / "Görev yarına eklendi" / "Görev güncellendi". Tekrarlı yeni
 * görevde "Tekrarlayan görev eklendi"; ilk örnek bugün değilse "· ilki yarın" / "· ilki 16 Kasım".
 */
export function taskSavedToastText(
  values: Pick<TaskFormValues, "dueDate" | "recurrence">,
  editing: boolean,
  todayKey: string,
): string {
  if (editing) return "Görev güncellendi";
  if (values.recurrence) {
    if (values.dueDate === todayKey) return "Tekrarlayan görev eklendi";
    const first =
      relativeDayLabel(values.dueDate, todayKey)?.toLocaleLowerCase("tr") ?? shortDateLabel(values.dueDate, todayKey);
    return `Tekrarlayan görev eklendi · ilki ${first}`;
  }
  return values.dueDate === todayKey ? "Görev eklendi" : `Görev ${dativeDayLabel(values.dueDate, todayKey)} eklendi`;
}
