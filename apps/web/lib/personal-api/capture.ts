import type { TaskDateKey } from "@lumimate/shared";
import { parseQuickTask, stripQuickTokens, type QuickToken } from "@/lib/features/tasks/quick-parse";
import { PERSONAL_API_LIMITS } from "./constants";

// Kişisel API gövdelerinin doğrulanması ve görev metninin ayrıştırılması (saf; route'lar ve birim testleri kullanır).
//
// Görev: { "text": "yarın 15:00 dişçi" }. Metin uygulamanın hızlı eklemesiyle aynı ayrıştırıcıdan geçer
// (lib/features/tasks/quick-parse.ts): bulunan ilk tarih ve saat ifadesi uygulanır ve başlıktan çıkarılır. Tarih yoksa
// görev bugüne (İstanbul) yazılır. Saat yoksa görev saatsizdir. Saat aralığı ("14:00-15:30") olduğu gibi alınır; tek
// saat verilirse görev formundaki gibi bir saatlik blok olur (bitiş en geç 23:59).
//
// Su: { "ml": 250 }, 1-2000 arası tam sayı; bugüne (İstanbul) yazılır.

export type TaskCapture = {
  title: string;
  dueDate: TaskDateKey;
  startTime: string | null;
  endTime: string | null;
};

export type WaterCapture = { amountMl: number };

export type Parsed<T> = { ok: true; value: T } | { ok: false; message: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Yalnız izin verilen alanlar: yazım hatası ("txt") sessizce yok sayılmasın. Ad kısaltılarak döner. */
function unknownField(body: Record<string, unknown>, allowed: readonly string[]): string | null {
  const extra = Object.keys(body).find((key) => !allowed.includes(key));
  return extra === undefined ? null : extra.slice(0, 40);
}

const DAY_LAST_MINUTE = 23 * 60 + 59;
const DEFAULT_DURATION_MINUTES = 60;

function toMinutes(time: string) {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

function fromMinutes(minutes: number) {
  const clamped = Math.max(0, Math.min(DAY_LAST_MINUTE, minutes));
  return `${String(Math.floor(clamped / 60)).padStart(2, "0")}:${String(clamped % 60).padStart(2, "0")}`;
}

/** Tek saat: bir saatlik blok; gün sonunu aşarsa 23:59'da biter, başlangıçla aynı kalırsa bitiş yoktur. */
function defaultEndTime(startTime: string) {
  const end = fromMinutes(toMinutes(startTime) + DEFAULT_DURATION_MINUTES);
  return end > startTime ? end : null;
}

export function parseTaskCapture(body: unknown, todayKey: TaskDateKey): Parsed<TaskCapture> {
  if (!isRecord(body)) return { ok: false, message: 'Gövde bir JSON nesnesi olmalı: { "text": "yarın 15:00 dişçi" }.' };
  const extra = unknownField(body, ["text"]);
  if (extra !== null) return { ok: false, message: `Bilinmeyen alan: "${extra}". Yalnız "text" gönderilir.` };
  if (typeof body.text !== "string") return { ok: false, message: '"text" alanı metin olmalı.' };

  const text = body.text.replace(/\s+/g, " ").trim();
  if (!text) return { ok: false, message: '"text" boş olamaz.' };
  // Boşluk dışındaki kontrol karakterleri (NUL vb.) veritabanına gitmez.
  if (/[\u0000-\u001f\u007f]/.test(text)) return { ok: false, message: '"text" kontrol karakteri içeremez.' };
  if (text.length > PERSONAL_API_LIMITS.taskTextMax) {
    return { ok: false, message: `"text" en çok ${PERSONAL_API_LIMITS.taskTextMax} karakter olabilir.` };
  }

  const parsed = parseQuickTask(text, todayKey);
  const tokens: QuickToken[] = [];
  if (parsed.date) tokens.push(parsed.date);
  if (parsed.time) tokens.push(parsed.time);
  const title = stripQuickTokens(text, tokens).trim();
  if (!title) return { ok: false, message: "Görev adı boş kaldı; tarih ve saatin yanına ne yapılacağını da yaz." };

  const startTime = parsed.time?.startTime ?? null;
  const endTime = parsed.time ? (parsed.time.endTime ?? defaultEndTime(parsed.time.startTime)) : null;

  return {
    ok: true,
    value: {
      title,
      dueDate: parsed.date?.dateKey ?? todayKey,
      startTime,
      endTime: startTime && endTime && endTime > startTime ? endTime : null,
    },
  };
}

export function parseWaterCapture(body: unknown): Parsed<WaterCapture> {
  const { waterMinMl: min, waterMaxMl: max } = PERSONAL_API_LIMITS;
  const range = `"ml" ${min} ile ${max} arasında bir tam sayı olmalı.`;
  if (!isRecord(body)) return { ok: false, message: 'Gövde bir JSON nesnesi olmalı: { "ml": 250 }.' };
  const extra = unknownField(body, ["ml"]);
  if (extra !== null) return { ok: false, message: `Bilinmeyen alan: "${extra}". Yalnız "ml" gönderilir.` };
  const amount = body.ml;
  if (typeof amount !== "number" || !Number.isInteger(amount) || amount < min || amount > max) {
    return { ok: false, message: range };
  }
  return { ok: true, value: { amountMl: amount } };
}
