import { normalizeQuickText, parseQuickTask, stripQuickTokens, type QuickToken } from "@/lib/features/tasks/quick-parse";
import type { TaskFormValues } from "@/lib/features/tasks/types";
import { fromMinutes, toMinutes } from "./task-visuals";

// Görev formunun durumu ve hızlı eklemenin (başlıktaki "yarın 9'da" gibi ifadeler) saf kuralları.
// Başlık yazıldıkça ifade bulunur ve tarih/saat forma bir kez uygulanır; kullanıcı sonra elle değiştirebilir.
// Çipten geri alınca değer (elle değişmediyse) eski hâline döner ve ifade görev adının parçası olarak kalır.
// Kaydedilen ad, uygulanan ifadeler çıkarılmış hâlidir.

type AppliedDate = { phrase: string; dateKey: string; previous: string };
type AppliedTime = {
  phrase: string;
  startTime: string;
  endTime: string;
  previous: { startTime: string; endTime: string };
};

export type TaskFormState = {
  values: TaskFormValues;
  /** Başlıktan uygulanan tarih ifadesi (yoksa null). */
  date: AppliedDate | null;
  time: AppliedTime | null;
  /** Çipten geri alınan ifadeler: aynı ifade yeniden uygulanmaz. */
  ignored: { date: string | null; time: string | null };
};

export function createFormState(values: TaskFormValues): TaskFormState {
  return { values, date: null, time: null, ignored: { date: null, time: null } };
}

const phraseOf = (token: QuickToken) => normalizeQuickText(token.text).replace(/\s+/g, " ").trim();

/**
 * Başlangıç saati yeni değere taşınır; bitiş varsa süre korunur (sabah çipi 18:00–19:00'ı 09:00–10:00 yapar).
 * Bitiş günü aşarsa 23:59'da kalır.
 */
export function moveStartTime(values: Pick<TaskFormValues, "startTime" | "endTime">, startTime: string) {
  if (!values.endTime) return { startTime, endTime: "" };
  const duration = Math.max(0, toMinutes(values.endTime) - toMinutes(values.startTime));
  return { startTime, endTime: fromMinutes(toMinutes(startTime) + duration) };
}

/** Başlık değişti: ifadeler yeniden bulunur; yeni ifade uygulanır, kalkan ifadenin değeri geri alınır. */
export function withTitle(state: TaskFormState, title: string, todayKey: string): TaskFormState {
  const parsed = parseQuickTask(title, todayKey);
  let values: TaskFormValues = { ...state.values, title };
  let { date, time } = state;

  const dateToken = parsed.date && phraseOf(parsed.date) !== state.ignored.date ? parsed.date : null;
  if (dateToken) {
    const phrase = phraseOf(dateToken);
    if (!date || date.phrase !== phrase || date.dateKey !== dateToken.dateKey) {
      const previous = date ? date.previous : values.dueDate;
      values = { ...values, dueDate: dateToken.dateKey };
      date = { phrase, dateKey: dateToken.dateKey, previous };
    }
  } else if (date) {
    if (values.dueDate === date.dateKey) values = { ...values, dueDate: date.previous };
    date = null;
  }

  const timeToken = parsed.time && phraseOf(parsed.time) !== state.ignored.time ? parsed.time : null;
  if (timeToken) {
    const phrase = phraseOf(timeToken);
    if (!time || time.phrase !== phrase) {
      const previous = time ? time.previous : { startTime: values.startTime, endTime: values.endTime };
      const next = timeToken.endTime
        ? { startTime: timeToken.startTime, endTime: timeToken.endTime }
        : moveStartTime(previous, timeToken.startTime);
      values = { ...values, ...next };
      time = { phrase, ...next, previous };
    }
  } else if (time) {
    if (values.startTime === time.startTime && values.endTime === time.endTime) values = { ...values, ...time.previous };
    time = null;
  }

  return { ...state, values, date, time };
}

/** Çipten geri al: değer elle değişmediyse eski hâline döner, ifade görev adında kalır ve yeniden uygulanmaz. */
export function dismissQuickToken(state: TaskFormState, kind: "date" | "time"): TaskFormState {
  if (kind === "date" && state.date) {
    const { date } = state;
    const values = state.values.dueDate === date.dateKey ? { ...state.values, dueDate: date.previous } : state.values;
    return { ...state, values, date: null, ignored: { ...state.ignored, date: date.phrase } };
  }
  if (kind === "time" && state.time) {
    const { time } = state;
    const untouched = state.values.startTime === time.startTime && state.values.endTime === time.endTime;
    const values = untouched ? { ...state.values, ...time.previous } : state.values;
    return { ...state, values, time: null, ignored: { ...state.ignored, time: time.phrase } };
  }
  return state;
}

/** Başlıkta uygulanmış ifadelerin aralıkları (vurgulama ve çıkarma için). */
export function appliedTokens(state: TaskFormState, todayKey: string): QuickToken[] {
  if (!state.date && !state.time) return [];
  const parsed = parseQuickTask(state.values.title, todayKey);
  const tokens: QuickToken[] = [];
  if (state.date && parsed.date && phraseOf(parsed.date) === state.date.phrase) tokens.push(parsed.date);
  if (state.time && parsed.time && phraseOf(parsed.time) === state.time.phrase) tokens.push(parsed.time);
  return tokens;
}

/** Kaydedilecek ad: uygulanan ifadeler çıkarılmış başlık. */
export function effectiveTitle(state: TaskFormState, todayKey: string): string {
  return stripQuickTokens(state.values.title, appliedTokens(state, todayKey)).trim();
}
