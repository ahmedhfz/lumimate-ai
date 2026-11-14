import { PERSONAL_API_LIMITS, PERSONAL_API_PATHS } from "@/lib/personal-api/constants";

// Ayarlar → AI → Bağlantılar → Ana ekran kısayolları: kişisel API anahtarlarının saf görünüm kuralları (satır özeti,
// zaman metinleri, hata mesajları, kurulum örnekleri). Veri katmanı use-personal-api-keys.ts, panel PersonalApiSheet.

export type PersonalApiKey = {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
};

/** Yeni anahtar: kendisi yalnız üretim cevabında bir kez gelir ve yalnız panel açıkken bellekte durur. */
export type CreatedPersonalApiKey = { id: string; name: string; key: string };

type KeyRow = {
  id: unknown;
  name: unknown;
  key_prefix: unknown;
  created_at: unknown;
  last_used_at?: unknown;
  revoked_at?: unknown;
};

const optionalText = (value: unknown) => (typeof value === "string" && value ? value : null);

/** RPC satırı → model; beklenmeyen satır atlanır. */
export function mapPersonalApiKeys(rows: unknown): PersonalApiKey[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((row: KeyRow) =>
    row &&
    typeof row.id === "string" &&
    typeof row.name === "string" &&
    typeof row.key_prefix === "string" &&
    typeof row.created_at === "string"
      ? [
          {
            id: row.id,
            name: row.name,
            prefix: row.key_prefix,
            createdAt: row.created_at,
            lastUsedAt: optionalText(row.last_used_at),
            revokedAt: optionalText(row.revoked_at),
          },
        ]
      : [],
  );
}

export const activeKeys = (keys: readonly PersonalApiKey[]) => keys.filter((key) => !key.revokedAt);

const dayFormat = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", timeZone: "Europe/Istanbul" });
const dayYearFormat = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Europe/Istanbul",
});
const istanbulYear = new Intl.DateTimeFormat("en-CA", { year: "numeric", timeZone: "Europe/Istanbul" });

/** "13 Kas"; başka yıldaysa "13 Kas 2025". */
export function shortDate(iso: string, now: Date = new Date()) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return istanbulYear.format(date) === istanbulYear.format(now) ? dayFormat.format(date) : dayYearFormat.format(date);
}

/** "az önce", "5 dk önce", "3 sa önce", "dün", "13 Kas". */
export function relativeTime(iso: string, now: Date = new Date()) {
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return "";
  const minutes = Math.floor((now.getTime() - time) / 60_000);
  if (minutes < 1) return "az önce";
  if (minutes < 60) return `${minutes} dk önce`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} sa önce`;
  if (hours < 48) return "dün";
  return shortDate(iso, now);
}

export function lastUseText(key: Pick<PersonalApiKey, "lastUsedAt">, now: Date = new Date()) {
  return key.lastUsedAt ? `Son kullanım ${relativeTime(key.lastUsedAt, now)}` : "Henüz kullanılmadı";
}

/** Listedeki ikinci satır: etkin anahtarda oluşturulma ve son kullanım, iptal edilende iptal günü. */
export function keyDetail(key: PersonalApiKey, now: Date = new Date()) {
  if (key.revokedAt) return `İptal edildi · ${shortDate(key.revokedAt, now)}`;
  return `${shortDate(key.createdAt, now)} oluşturuldu · ${lastUseText(key, now)}`;
}

/** Ayarlar satırının durum metni. */
export function personalApiSummary(keys: readonly PersonalApiKey[], now: Date = new Date()) {
  const active = activeKeys(keys);
  if (active.length === 0) return "Tek dokunuşla su ve görev eklemek için anahtar oluştur";
  const used = active
    .map((key) => key.lastUsedAt)
    .filter((value): value is string => Boolean(value))
    .sort()
    .at(-1);
  const count = active.length === 1 ? "1 etkin anahtar" : `${active.length} etkin anahtar`;
  return `${count} · ${used ? `son kullanım ${relativeTime(used, now)}` : "henüz kullanılmadı"}`;
}

/** Ad: kırpılır, iç boşluklar teke iner (veritabanı aynı kuralı uygular). */
export function normalizeKeyName(name: string) {
  return name.replace(/\s+/g, " ").trim();
}

export function keyNameError(name: string): string | null {
  const clean = normalizeKeyName(name);
  if (!clean) return "Anahtara bir ad ver (ör. Telefonum).";
  if (clean.length > PERSONAL_API_LIMITS.keyNameMax) return `Ad en çok ${PERSONAL_API_LIMITS.keyNameMax} karakter olabilir.`;
  return null;
}

type RpcError = { code?: string | null; details?: string | null } | null | undefined;

/** Üretim hatası → kullanıcı metni (ham veritabanı mesajı gösterilmez). */
export function createKeyErrorMessage(error: RpcError) {
  if (error?.code === "54000" && error.details === "active_limit") {
    return `En çok ${PERSONAL_API_LIMITS.maxActiveKeys} etkin anahtar olabilir; yenisi için birini iptal et.`;
  }
  if (error?.code === "54000") return "Bugün çok fazla anahtar oluşturuldu; yarın tekrar dene.";
  if (error?.code === "22023") return "Ad 1-40 karakter olmalı.";
  if (error?.code === "42501") return "Oturumun yenilenmeli; sayfayı yenileyip tekrar dene.";
  return "Anahtar oluşturulamadı. Tekrar dene.";
}

export function revokeKeyErrorMessage(error: RpcError) {
  if (error?.code === "P0002") return "Anahtar bulunamadı; liste yenilendi.";
  return "Anahtar iptal edilemedi. Tekrar dene.";
}

export type ShortcutExample = {
  id: "water" | "task";
  title: string;
  url: string;
  body: string;
  note: string;
};

/** Kurulum örnekleri (adres sayfanın kökeninden). */
export function shortcutExamples(origin: string): ShortcutExample[] {
  return [
    {
      id: "water",
      title: "Su ekle (+250 ml)",
      url: `${origin}${PERSONAL_API_PATHS.water}`,
      body: '{"ml": 250}',
      note: `Bugüne yazılır; ${PERSONAL_API_LIMITS.waterMinMl}-${PERSONAL_API_LIMITS.waterMaxMl} ml.`,
    },
    {
      id: "task",
      title: "Görev ekle",
      url: `${origin}${PERSONAL_API_PATHS.tasks}`,
      body: '{"text": "yarın 15:00 dişçi"}',
      note: "Tarih ve saat uygulamadaki hızlı eklemeyle aynı çözülür; metni her seferinde sormak için kısayola bir metin değişkeni ekleyip gövdede kullan.",
    },
  ];
}
