import { addDaysToDateKey, isTaskDateKey, type TaskDateKey } from "@lumimate/shared";
import { getWeekStartDateKey } from "../date/range.ts";
import { formatWeekRange, formatWeekRangeLong } from "../nutrition/weekly.ts";

// Haftalık değerlendirmenin hafta seçimi: Pazartesi–Pazar takvim haftası, günler İstanbul günü ("YYYY-MM-DD").
// Değerlendirilebilen hafta Pazar'ı gelmiş haftadır: Pazar günü bu hafta, diğer günler geçen hafta en yenisidir; en eskisi
// bu haftadan 12 hafta öncesidir. Aynı pencereyi veritabanı da uygular (claim_weekly_review_generation,
// 20261116130000_add_weekly_reviews). Tarayıcıya ve veritabanına dokunmaz; birim testleri
// tests/unit/weekly-review-model.test.mjs içindedir.

/** Bu haftadan en çok kaç hafta geriye gidilir (veritabanında `current_week_start - 84`). */
export const WEEKLY_REVIEW_PAST_WEEKS = 12;

/** Adres: `/dashboard/progress?review=week[&week=YYYY-MM-DD]` paneli açar (bildirim ve bağlantılar için). */
export const WEEKLY_REVIEW_PARAM = "review";
export const WEEKLY_REVIEW_PARAM_VALUE = "week";
export const WEEKLY_REVIEW_WEEK_PARAM = "week";
export const WEEKLY_REVIEW_HREF = `/dashboard/progress?${WEEKLY_REVIEW_PARAM}=${WEEKLY_REVIEW_PARAM_VALUE}`;

/** Bugünün haftasının Pazartesi'si. */
export function currentWeekStart(todayKey: string): TaskDateKey {
  return getWeekStartDateKey(todayKey);
}

/** En yeni değerlendirilebilir hafta: bugün Pazar ise bu hafta, değilse geçen hafta. */
export function latestReviewWeek(todayKey: string): TaskDateKey {
  const current = currentWeekStart(todayKey);
  return addDaysToDateKey(current, 6) <= todayKey ? current : addDaysToDateKey(current, -7);
}

/** En eski değerlendirilebilir hafta (bu haftadan 12 hafta önce). */
export function oldestReviewWeek(todayKey: string): TaskDateKey {
  return addDaysToDateKey(currentWeekStart(todayKey), -7 * WEEKLY_REVIEW_PAST_WEEKS);
}

/** Hafta Pazartesi'yle başlıyor ve pencerenin içinde mi. */
export function isReviewableWeek(weekStart: string, todayKey: string): boolean {
  if (!isTaskDateKey(weekStart) || getWeekStartDateKey(weekStart) !== weekStart) return false;
  return weekStart <= latestReviewWeek(todayKey) && weekStart >= oldestReviewWeek(todayKey);
}

/** Herhangi bir günü haftasının Pazartesi'sine ve pencereye oturtur (pencere dışı en yakın sınıra). */
export function clampReviewWeek(dateKey: string, todayKey: string): TaskDateKey {
  if (!isTaskDateKey(dateKey)) return latestReviewWeek(todayKey);
  const start = getWeekStartDateKey(dateKey);
  const latest = latestReviewWeek(todayKey);
  const oldest = oldestReviewWeek(todayKey);
  if (start > latest) return latest;
  if (start < oldest) return oldest;
  return start;
}

/** Önceki (−1) ya da sonraki (+1) hafta, pencereye oturtulmuş. */
export function shiftReviewWeek(weekStart: string, amount: number, todayKey: string): TaskDateKey {
  return clampReviewWeek(addDaysToDateKey(clampReviewWeek(weekStart, todayKey), amount * 7), todayKey);
}

/** Hafta gezinmesi: geri (pencerenin başına kadar) ve ileri (en yeni haftaya kadar). */
export function reviewWeekNav(weekStart: string, todayKey: string) {
  const start = clampReviewWeek(weekStart, todayKey);
  return {
    isLatest: start === latestReviewWeek(todayKey),
    canGoBack: start > oldestReviewWeek(todayKey),
    canGoForward: start < latestReviewWeek(todayKey),
  };
}

/** Haftanın bu haftadan kaç hafta önce olduğu (bu hafta 0). */
export function reviewWeeksBack(weekStart: string, todayKey: string) {
  const days = (Date.parse(`${currentWeekStart(todayKey)}T00:00:00Z`) - Date.parse(`${weekStart}T00:00:00Z`)) / 86_400_000;
  return Math.round(days / 7);
}

/**
 * Başlık: aralık ("10 – 16 Kas", "27 Eki – 2 Kas") ve göreli ad ("Bu hafta", "Geçen hafta", "3 hafta önce");
 * `spoken` ekran okuyucu metnidir ("Geçen hafta, 10 – 16 Kasım").
 */
export function reviewWeekLabel(weekStart: string, todayKey: string) {
  const back = reviewWeeksBack(weekStart, todayKey);
  const relative = back <= 0 ? "Bu hafta" : back === 1 ? "Geçen hafta" : `${back} hafta önce`;
  return { range: formatWeekRange(weekStart), relative, spoken: `${relative}, ${formatWeekRangeLong(weekStart, todayKey)}` };
}

type SearchParamsLike = { get(name: string): string | null };

/**
 * Derin bağlantı: `?review=week` paneli en yeni değerlendirilebilir haftayla, `&week=YYYY-MM-DD` o haftayla (pencereye
 * oturtulur) açar. Parametre yoksa null.
 */
export function readReviewDeepLink(params: SearchParamsLike, todayKey: string): { weekStart: TaskDateKey } | null {
  if (params.get(WEEKLY_REVIEW_PARAM) !== WEEKLY_REVIEW_PARAM_VALUE) return null;
  const raw = params.get(WEEKLY_REVIEW_WEEK_PARAM);
  return { weekStart: raw && isTaskDateKey(raw) ? clampReviewWeek(raw, todayKey) : latestReviewWeek(todayKey) };
}

/** Derin bağlantı parametreleri çıkarılmış sorgu ("" ya da "?…"; diğer parametreler korunur). */
export function withoutReviewDeepLink(search: string) {
  const params = new URLSearchParams(search);
  if (params.get(WEEKLY_REVIEW_PARAM) !== WEEKLY_REVIEW_PARAM_VALUE) return search;
  params.delete(WEEKLY_REVIEW_PARAM);
  params.delete(WEEKLY_REVIEW_WEEK_PARAM);
  const query = params.toString();
  return query ? `?${query}` : "";
}
