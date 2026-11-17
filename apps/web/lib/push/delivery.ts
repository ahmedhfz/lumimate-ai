import { createHash, timingSafeEqual } from "node:crypto";
import type { PushKind } from "./payload";

// Göndericinin saf kuralları (sunucu): sır karşılaştırması, push servisi yanıtının sonuca eşlenmesi ve gönderim
// seçenekleri. Sonuç adları veritabanındaki report_push_deliveries ile aynıdır.

export type PushOutcome = "sent" | "gone" | "retry" | "failed";

/**
 * Bilinen push servisleri (Chrome/Android FCM, Firefox, Safari, Edge). Veritabanındaki
 * app_private.push_endpoint_allowed ile aynı kural; gönderici başka adrese istek atmaz.
 */
const PUSH_ENDPOINT_PATTERN =
  /^https:\/\/(fcm\.googleapis\.com|android\.googleapis\.com|web\.push\.apple\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)\/\S+$/;

export function isAllowedPushEndpoint(endpoint: unknown): endpoint is string {
  return typeof endpoint === "string" && endpoint.length <= 1024 && PUSH_ENDPOINT_PATTERN.test(endpoint);
}

/** "Authorization: Bearer <sır>" başlığından sırrı alır; yoksa null. */
export function readBearerToken(header: string | null | undefined) {
  if (!header) return null;
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header);
  return match ? match[1] : null;
}

const MIN_SECRET_LENGTH = 32;

/**
 * Sabit zamanlı sır karşılaştırması. Uzunluk farkı sızmasın diye özetler karşılaştırılır. Beklenen sır yoksa ya da
 * kısaysa (yanlış yapılandırma) hiçbir değer eşleşmez.
 */
export function secretsMatch(provided: string | null | undefined, expected: string | null | undefined) {
  if (!provided || !expected || expected.length < MIN_SECRET_LENGTH) return false;
  const left = createHash("sha256").update(provided, "utf8").digest();
  const right = createHash("sha256").update(expected, "utf8").digest();
  return timingSafeEqual(left, right);
}

/**
 * Push servisi yanıtı → sonuç. 2xx gönderildi; 404/410 abonelik artık yok; 429 ve 5xx ile durum kodu olmayan ağ
 * hataları yeniden denenir; diğer 4xx (400 biçim, 401/403 VAPID uyuşmazlığı, 413 büyük yük) kalıcı hatadır.
 */
export function classifyPushStatus(statusCode: number | null | undefined): PushOutcome {
  if (typeof statusCode !== "number" || !Number.isFinite(statusCode)) return "retry";
  if (statusCode >= 200 && statusCode < 300) return "sent";
  if (statusCode === 404 || statusCode === 410) return "gone";
  if (statusCode === 429 || statusCode >= 500) return "retry";
  return "failed";
}

/** web-push hatasından durum kodu (WebPushError.statusCode); ağ hatasında null. */
export function pushErrorStatus(error: unknown): number | null {
  if (typeof error === "object" && error !== null && "statusCode" in error) {
    const statusCode = (error as { statusCode?: unknown }).statusCode;
    return typeof statusCode === "number" ? statusCode : null;
  }
  return null;
}

export type PushSendOptions = {
  TTL: number;
  urgency: "very-low" | "low" | "normal" | "high";
  topic?: string;
};

/**
 * Gönderim seçenekleri. TTL kuyruktaki son geçerlilik anına kadardır (görev için en çok 30 dk, önceden bildirimi en
 * geç başlangıçta). Saate bağlı hatırlatmalar (görev, seri, günü kapat, su, öğün) ve deneme anlık gitmeli (high:
 * Android'in uyku modunda saatler gecikmesin); sabah özeti ve haftalık değerlendirme normal. Topic, cihaz
 * çevrimdışıyken bekleyen aynı türden eski mesajın yerine yenisinin geçmesini sağlar (görevlerde kullanılmaz: farklı
 * görevler birbirini silmesin).
 */
export function pushSendOptions(kind: PushKind, ttlSeconds: number): PushSendOptions {
  const TTL = Math.max(60, Math.min(Math.round(ttlSeconds) || 60, 24 * 60 * 60));
  if (kind === "daily_summary") return { TTL, urgency: "normal", topic: "daily-summary" };
  if (kind === "streak_warning") return { TTL, urgency: "high", topic: "streak-warning" };
  if (kind === "day_close") return { TTL, urgency: "high", topic: "day-close" };
  if (kind === "weekly_review") return { TTL, urgency: "normal", topic: "weekly-review" };
  if (kind === "water_reminder") return { TTL, urgency: "high", topic: "water" };
  if (kind === "meal_reminder") return { TTL, urgency: "high", topic: "meal" };
  return { TTL, urgency: "high" };
}
