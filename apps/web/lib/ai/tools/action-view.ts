// Eylem kartı modeli: sunucunun istemciye gönderdiği `ActionView` ve durumdan arayüz durumuna giden saf yardımcılar.
//
// İSTEMCİ DE İÇE AKTARIR: bu dosya sunucuya özel hiçbir şey (Supabase, Anthropic, node:crypto, registry) içe aktarmaz;
// yalnız `constants.ts` ve `client-link.ts`'e dayanır. Kart bileşeni şuradan alır:
// `import { ... } from "@/lib/ai/tools/action-view"`.
//
// Yaşam döngüsü (`ai_tool_calls.status`):
//   doğrudan yazma : running → applied | failed ;  applied → undoing → undone | undo_failed (undo_failed → undoing)
//   onaylı yazma   : pending → running → applied | failed ;  pending → rejected ;  pending (süresi geçti) → expired
// `expired` tembeldir: satır `pending` kalır, `expires_at <= now` ise görünümde `expired` sayılır. Takılı kalan
// `running` / `undoing` da görünümde `failed` / `undo_failed` + `interrupted` sayılır (bkz. `effectiveActionStatus`).

import type { ClientLink } from "./client-link.ts";
import { STALE_RUNNING_MS, TOOL_ERROR } from "./constants.ts";

export const ACTION_STATUSES = [
  "pending",
  "running",
  "applied",
  "failed",
  "rejected",
  "expired",
  "undoing",
  "undone",
  "undo_failed",
] as const;

export type ActionStatus = (typeof ACTION_STATUSES)[number];

/**
 * Aracın ait olduğu ekran: istemci eylem uygulanınca/geri alınınca hangi veriyi yenileyeceğini buradan bilir.
 * `messaging`: mesaj taslağı (WhatsApp); uygulamada yenilenecek veri yok. `weather` yalnız okuma aracıdır (kart ve
 * değişen veri üretmez); domain araç durum etiketini ("Hava durumuna bakıyor…") seçer. `memory`: Lumi'nin bellek
 * belgesi ("Bellek güncellendi" kartı; istemci bellek panellerini yeniler).
 */
export type ToolDomain = "tasks" | "nutrition" | "calendar" | "messaging" | "weather" | "memory";

/** Çağrının nasıl yürüdüğü: `direct` hemen uygulandı (geri al sunulur), `approval` onay kartı bekledi. */
export type ActionMode = "direct" | "approval";

/** Kartta "önce → sonra" satırı (ör. Başlık: "Rapor" → "Raporu bitir"). Değer yoksa null. */
export type ActionDiffRow = {
  label: string;
  before: string | null;
  after: string | null;
};

/**
 * Aracın `prepare` aşamasında ürettiği, kullanıcıya gösterilecek özet. Gerçek kimlik (UUID) ve ham harici metin içermez;
 * kısa ve kullanıcı diliyle yazılır. Onaylı eylemde kart tam olarak bunu gösterir ve onaydan sonra çalışan şey budur.
 */
export type ActionPreview = {
  /** Tek satır ne yapılacağı: "Görev ekle: Raporu bitir". */
  title: string;
  /** Ayrıntı satırları: "Yarın 10:00", "Öncelik: yüksek". */
  lines: string[];
  diff?: ActionDiffRow[];
  /** Dikkat notları: "Takvimdeki bir etkinlik okunduğu için onayın isteniyor." */
  warnings: string[];
  /** Bu çağrı uygulandıktan sonra geri alınabilir mi (aracın `undo`'su varsa bile çağrıya göre false olabilir). */
  undoable: boolean;
  /**
   * Yalnız `client_link` araçlarında: kullanıcının kendi açacağı bağlantının verisi (WhatsApp alıcısı ve metnin
   * tamamı). URL'i istemci kurar (`client-link.ts`); kart metni ve alıcıyı olduğu gibi gösterir.
   */
  clientLink?: ClientLink;
};

/**
 * Aracın `execute` sonucunda isteğe bağlı verdiği kart özeti: uygulanan eylemin kartında önizlemenin üstüne konur
 * (ör. öğün eklendikten sonra hesaplanan kalemler ve kalori). Verilmeyen alan önizlemeden gelir; `warnings` verilmezse
 * uygulanmış kartta uyarı gösterilmez (önizleme uyarıları karar öncesine aittir). Ham harici metin (takvim) taşımaz.
 */
export type ActionResultCard = {
  title?: string;
  lines?: string[];
  warnings?: string[];
};

export type ActionView = {
  /** `ai_tool_calls.id`; approve/reject/undo uç noktasına bu gönderilir. */
  id: string;
  tool: string;
  domain: ToolDomain;
  risk: ActionMode;
  /** Etkin durum: süresi geçmiş `pending` burada `expired`, yarıda kalmış `running` burada `failed` olur. */
  status: ActionStatus;
  title: string;
  lines: string[];
  diff?: ActionDiffRow[];
  warnings: string[];
  /** Sunucu saatiyle şu an geri alınabilir mi. İstemci zamanla değişeni `getActionControls` ile yeniden hesaplar. */
  undoable: boolean;
  /** ISO zaman; geri alma bu ana kadar açık. */
  undoExpiresAt?: string;
  /** ISO zaman; onay kartı bu ana kadar geçerli (yalnız onaylı eylemde). */
  expiresAt?: string;
  /** `failed` / `undo_failed` durumunda kısa kod; metni `actionErrorMessage` verir. */
  errorCode?: string;
  /**
   * Başlık, satırlar ve uyarılar uygulanan sonucun özetidir (aracın `ActionResultCard`'ı), önizleme değil. Satırlar
   * bir listedir (her biri ayrı satırda gösterilir) ve uyarılar uygulanmış kartta da görünür.
   */
  resultSummary?: true;
  /**
   * Kullanıcının kendi açacağı bağlantı (WhatsApp taslağı). Varsa eylem sunucuda hiçbir şey değiştirmedi: `applied`
   * "taslak hazır, gönderilmedi" demektir ("Yapıldı" değil); kart metni, alıcıyı ve bağlantıyı gösterir.
   */
  clientLink?: ClientLink;
};

export function isActionStatus(value: unknown): value is ActionStatus {
  return typeof value === "string" && (ACTION_STATUSES as readonly string[]).includes(value);
}

function isPast(iso: string | null | undefined, now: Date) {
  if (!iso) return false;
  const time = Date.parse(iso);
  return Number.isFinite(time) && time <= now.getTime();
}

/**
 * Saklanan durumdan etkin durumu üretir (saf). Süresi geçmiş onay kartı `expired`. `STALE_RUNNING_MS`'ten uzun süre
 * `running` kalan satır (sunucu işlevi yarıda öldü) `failed` + `interrupted`, `undoing` kalan satır `undo_failed` +
 * `interrupted` sayılır: yeniden çalıştırılmaz, kullanıcıya sonucu kontrol etmesi söylenir. Yarıda kalan geri alma
 * yeniden denenemez (DB `undoing`'den sahiplenmeye izin vermez); `getActionControls` "Geri al"ı sunmaz.
 *
 * `runningSince`: satırın bu duruma girdiği an: `running` için karar ya da kayıt anı, `undoing` için geri almanın
 * başladığı an (`ai_tool_calls.undo_started_at`). Böylece eski bir eylemin SÜREN geri alması başka bir okuyucuya (ör.
 * ikinci sekme) `interrupted` görünmez.
 */
export function effectiveActionStatus(
  input: { status: ActionStatus; expiresAt?: string | null; runningSince?: string | null },
  now: Date,
): { status: ActionStatus; interrupted: boolean } {
  if (input.status === "pending" && isPast(input.expiresAt, now)) {
    return { status: "expired", interrupted: false };
  }

  if ((input.status === "running" || input.status === "undoing") && input.runningSince) {
    const since = Date.parse(input.runningSince);
    if (Number.isFinite(since) && now.getTime() - since >= STALE_RUNNING_MS) {
      return { status: input.status === "running" ? "failed" : "undo_failed", interrupted: true };
    }
  }

  return { status: input.status, interrupted: false };
}

/** Geri alma yarıda kaldı (sonucu bilinmiyor): yeniden denenemez, kart "Geri al" sunmaz. */
function isInterruptedUndo(view: Pick<ActionView, "status" | "errorCode">): boolean {
  return view.status === "undo_failed" && view.errorCode === TOOL_ERROR.interrupted;
}

export type ActionControls = {
  canApprove: boolean;
  canReject: boolean;
  canUndo: boolean;
  /** Sunucuda iş sürüyor (uygulanıyor / geri alınıyor): düğmeler kilitli, kısa aralıkla yeniden okunabilir. */
  busy: boolean;
  /** Bu durumdan sonra kullanıcı eylemi kalmadı. */
  final: boolean;
};

/** Kart düğmeleri; `now` istemci saatidir (kart açıkken onay ve geri alma süresi dolabilir). */
export function getActionControls(view: ActionView, now: Date): ActionControls {
  const expired = view.status === "pending" && isPast(view.expiresAt, now);
  const status: ActionStatus = expired ? "expired" : view.status;
  const canDecide = status === "pending";
  const canUndo =
    view.undoable &&
    (status === "applied" || status === "undo_failed") &&
    !isInterruptedUndo(view) &&
    !isPast(view.undoExpiresAt, now);
  const busy = status === "running" || status === "undoing";

  return {
    canApprove: canDecide,
    canReject: canDecide,
    canUndo,
    busy,
    final: !canDecide && !canUndo && !busy,
  };
}

const STATUS_LABELS: Record<ActionStatus, string> = {
  pending: "Onay bekliyor",
  running: "Uygulanıyor",
  applied: "Yapıldı",
  failed: "Yapılamadı",
  rejected: "Vazgeçildi",
  expired: "Süresi doldu",
  undoing: "Geri alınıyor",
  undone: "Geri alındı",
  undo_failed: "Geri alınamadı",
};

export function actionStatusLabel(status: ActionStatus): string {
  return STATUS_LABELS[status];
}

/**
 * Bağlantı kartının (WhatsApp taslağı) durumları: sunucuda bir şey yapılmadı, kullanıcı mesajı kendisi gönderir.
 * "Yapıldı" denmez. Diğer durumlar (bekleme, geri alma) bu araçta oluşmaz; olursa genel etiket kullanılır.
 */
const CLIENT_LINK_STATUS_LABELS: Partial<Record<ActionStatus, string>> = {
  running: "Hazırlanıyor",
  applied: "Taslak hazır",
  failed: "Hazırlanamadı",
};

/** Kartın durum etiketi: bağlantı kartında "Taslak hazır", diğerlerinde `actionStatusLabel`. */
export function actionViewStatusLabel(view: Pick<ActionView, "clientLink">, status: ActionStatus): string {
  return (view.clientLink ? CLIENT_LINK_STATUS_LABELS[status] : undefined) ?? STATUS_LABELS[status];
}

/**
 * Kartta görünen hata metinleri ("Yapılamadı · …", "Geri alınamadı · …", "Onaylanamadı · …"). Yürütücünün kodları
 * (`TOOL_ERROR`) ve araç dosyalarının ürettiği bütün kodlar burada olmalı: `ai-tools-error-messages.test.mjs` araç
 * dosyalarından kodları toplayıp denetler. Metin kısa, sakin ve yol gösterir; ham hata asla gösterilmez.
 */
const ERROR_MESSAGES: Record<string, string> = {
  // Yürütücü ve onay/geri al akışı
  timeout: "İşlem zamanında tamamlanmadı; sonucu kontrol et.",
  interrupted: "İşlem yarıda kaldı; sonucu kontrol et.",
  previous_attempt_unknown: "Önceki denemenin sonucu bilinmiyor; ilgili ekranda kontrol et.",
  stale_record: "Kayıt bu arada değiştiği için dokunulmadı; güncel hâline bak.",
  not_found: "Kayıt bulunamadı; silinmiş olabilir.",
  expired: "Onay süresi doldu.",
  undo_expired: "Geri alma süresi doldu.",
  not_undoable: "Bu işlem geri alınamaz.",
  tool_unavailable: "Bu işlem şu an kullanılamıyor.",
  unknown_tool: "Bu işlem desteklenmiyor.",
  tool_version_mismatch: "Bu kart eski bir sürüme ait; isteği yeniden yaz.",
  invalid_stored_args: "Kart bilgisi geçersiz; isteği yeniden yaz.",
  invalid_input: "Bilgilerden biri geçersiz; isteği yeniden yaz.",
  unknown_ref: "Kayıt bu sohbette bulunamadı; isteği yeniden yaz.",
  invalid_undo: "Geri alma bilgisi okunamadı.",
  turn_limit_reached: "Bu mesajda işlem sınırına gelindi; kalanını yeni mesajla iste.",
  result_too_large: "Sonuç çok uzun; isteği daralt.",
  missing_action_anchor: "Değişiklik kaydedilemediği için yapılmadı.",
  tool_failed: "İşlem tamamlanamadı; biraz sonra yeniden dene.",
  action_store_failed: "İşlem kaydı güncellenemedi. Tekrar dene.",
  // Beslenme
  date_out_of_range: "Bu tarihe kayıt yapılamaz; ileri günler kapalı.",
  invalid_values: "Değerlerden biri ya da tarih geçersiz; kayıt yapılmadı.",
  invalid_meal_values: "Hesaplanan değerlerden biri geçersiz; öğün eklenmedi.",
  not_authenticated: "Oturum doğrulanamadı; sayfayı yenileyip tekrar dene.",
  nutrition_db_failed: "Beslenme kayıtlarına şu an ulaşılamadı; biraz sonra yeniden dene.",
  meal_estimator_unavailable: "Öğün hesaplayıcı şu an kullanılamıyor; öğün eklenmedi.",
  meal_estimate_failed: "Öğün değerleri hesaplanamadı; biraz sonra yeniden dene.",
  meal_estimate_refused: "Bu tarif için değer hesaplanamadı; yediklerini farklı yazmayı dene.",
  no_food_found: "Yazdıklarında yiyecek bulunamadı; öğün eklenmedi.",
  // Google Takvim
  calendar_reauth: "Google Takvim bağlantısını Ayarlar › AI › Bağlantılar'dan yenile.",
  calendar_not_connected: "Google Takvim bağlı değil; Ayarlar › AI › Bağlantılar'dan bağlayabilirsin.",
  calendar_forbidden: "Bu takvimde yetkin yok; etkinliği Google Takvim'den düzenle.",
  calendar_read_only: "Bu takvime yazma yetkin yok; başka bir takvim seç.",
  calendar_conflict: "Etkinlik Google Takvim'deki bir kayıtla çakıştı; Google Takvim'den kontrol et.",
  calendar_rate_limited: "Google Takvim şu an yoğun; biraz sonra yeniden dene.",
  calendar_unavailable: "Google Takvim'e şu an ulaşılamıyor; biraz sonra yeniden dene.",
  google_account_not_found: "Bu işlemin Google hesabı artık bağlı değil; isteği yeniden yaz.",
  // Google Görevler
  google_tasks_no_permission: "Bu hesapta Görevler izni yok; Ayarlar › AI › Bağlantılar'da \"Yeniden bağla\" ile verebilirsin.",
  google_tasks_forbidden: "Bu görev listesinde yetkin yok; Google Görevler'den düzenle.",
  google_tasks_rate_limited: "Google Görevler şu an yoğun; biraz sonra yeniden dene.",
  google_tasks_unavailable: "Google Görevler'e şu an ulaşılamıyor; biraz sonra yeniden dene.",
  // Hava durumu (yalnız okuma: kartta görünmez, model ve telemetri kodu görür; liste bütünlüğü için burada)
  weather_location_missing: "Hava durumu için şehir seçilmemiş; Ayarlar › AI › Bağlantılar'dan seçebilirsin.",
  weather_location_unavailable: "Kayıtlı şehir okunamadı; biraz sonra yeniden dene.",
  weather_place_not_found: "Bu adla bir yer bulunamadı.",
  weather_out_of_range: "Tahmin yalnız bugün ve sonraki 6 gün için var.",
  weather_rate_limited: "Hava durumu servisi şu an yoğun; biraz sonra yeniden dene.",
  weather_unavailable: "Hava durumu servisine şu an ulaşılamıyor; biraz sonra yeniden dene.",
  // Bellek (yazmadan önceki hatalar kart açmaz; model ve telemetri görür. Geri al hataları kartta görünür.)
  memory_untrusted_context: "Sohbette harici içerik okunduğu için belleğe yazılmadı; istersen “Bunu hatırla: …” yaz.",
  memory_disabled: "Bellek kapalı; Ayarlar › AI'dan açabilirsin.",
  memory_daily_limit: "Bugünkü bellek güncelleme sınırı doldu; yarın yeniden dene.",
  memory_secret: "Şifre, kart ya da kimlik numarası gibi bilgiler belleğe yazılmaz.",
  memory_unsupported: "Senin mesajlarında dayanağı olmadığı için belleğe yazılmadı.",
  memory_rejected: "Bellek kurallarına uymadığı için yazılmadı.",
  memory_too_long: "Bellek dolu; Ayarlar'dan bazı satırları kısalt ya da sil.",
  memory_unavailable: "Belleğe şu an ulaşılamadı; biraz sonra yeniden dene.",
  memory_version_missing: "Bu sürüm artık geçmişte yok; Ayarlar'daki bellek geçmişine bak.",
  memory_changed: "Bellek bu arada değişti; Ayarlar'daki geçmişten geri yükleyebilirsin.",
};

/** Kartta metni tanımlı hata kodları (test: araçların ürettiği her kodun metni olmalı). */
export function hasActionErrorMessage(code: string): boolean {
  return Object.hasOwn(ERROR_MESSAGES, code);
}

/** Kart için kısa Türkçe hata metni; bilinmeyen kodda genel metin döner (ham hata asla gösterilmez). */
export function actionErrorMessage(code: string | null | undefined): string {
  return code && hasActionErrorMessage(code) ? ERROR_MESSAGES[code] : "İşlem tamamlanamadı.";
}
