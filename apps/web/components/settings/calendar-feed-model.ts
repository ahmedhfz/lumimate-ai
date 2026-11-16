import { calendarFeedUrl } from "@/lib/calendar-feed/constants";
import { relativeTime, shortDate } from "./personal-api-model";

// Ayarlar → AI → Bağlantılar → Takvim adresi: saf görünüm kuralları (satır özeti, durum metni, hata mesajları). Veri
// katmanı use-calendar-feed.ts, panel CalendarFeedSheet. Kanonik belge docs/CALENDAR_FEED.md.

export type CalendarFeed = {
  prefix: string;
  createdAt: string;
  lastFetchedAt: string | null;
};

/** Yeni adres: belirteç yalnız üretim cevabında bir kez gelir ve yalnız panel açıkken bellekte durur. */
export type CreatedCalendarFeed = { url: string; replaced: boolean };

type FeedRow = { token_prefix?: unknown; created_at?: unknown; last_fetched_at?: unknown };

/** RPC satırı (en çok bir) → model; satır yoksa ya da beklenmedikse null. */
export function mapCalendarFeed(rows: unknown): CalendarFeed | null {
  const row = (Array.isArray(rows) ? rows[0] : null) as FeedRow | null | undefined;
  if (!row || typeof row.token_prefix !== "string" || typeof row.created_at !== "string") return null;
  return {
    prefix: row.token_prefix,
    createdAt: row.created_at,
    lastFetchedAt: typeof row.last_fetched_at === "string" && row.last_fetched_at ? row.last_fetched_at : null,
  };
}

export function createdFeed(origin: string, token: string, replaced: boolean): CreatedCalendarFeed {
  return { url: calendarFeedUrl(origin, token), replaced };
}

export function lastFetchText(feed: Pick<CalendarFeed, "lastFetchedAt">, now: Date = new Date()) {
  return feed.lastFetchedAt ? `Son okunma ${relativeTime(feed.lastFetchedAt, now)}` : "Henüz okunmadı";
}

/** Ayarlar satırının durum metni. */
export function calendarFeedSummary(feed: CalendarFeed | null, now: Date = new Date()) {
  if (!feed) return "Görevlerini Google Takvim'de ve telefonunun takviminde gör";
  return `Açık · ${feed.lastFetchedAt ? `son okunma ${relativeTime(feed.lastFetchedAt, now)}` : "henüz okunmadı"}`;
}

/** Paneldeki adres satırının ikinci satırı: oluşturulma ve son okunma. */
export function calendarFeedDetail(feed: CalendarFeed, now: Date = new Date()) {
  return `${shortDate(feed.createdAt, now)} oluşturuldu · ${lastFetchText(feed, now)}`;
}

type RpcError = { code?: string | null } | null | undefined;

/** Üretim/yenileme hatası → kullanıcı metni (ham veritabanı mesajı gösterilmez). */
export function createFeedErrorMessage(error: RpcError, replacing: boolean) {
  if (error?.code === "42501") return "Oturumun yenilenmeli; sayfayı yenileyip tekrar dene.";
  return replacing ? "Yeni adres alınamadı. Tekrar dene." : "Adres oluşturulamadı. Tekrar dene.";
}

export function deleteFeedErrorMessage(error: RpcError) {
  if (error?.code === "42501") return "Oturumun yenilenmeli; sayfayı yenileyip tekrar dene.";
  return "Adres kapatılamadı. Tekrar dene.";
}
