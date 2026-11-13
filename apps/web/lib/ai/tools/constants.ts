// Asistan araç çağırma sisteminin sabitleri: tur bütçesi, süreler, Anthropic strict sınırları ve ortak hata kodları.
// İstemci de (action-view.ts üzerinden) içe aktarabilir; bu yüzden hiçbir modülü içe aktarmaz.

/** Bir kullanıcı mesajının cevabı (tur) boyunca en fazla bu kadar model isteği yapılır (araç sonuçlarıyla dönüşler dahil). */
export const MAX_MODEL_REQUESTS_PER_TURN = 4;
/** Bir turda en fazla bu kadar araç çağrısı çalıştırılır; fazlası `turn_limit_reached` hatası alır, çalıştırılmaz. */
export const MAX_TOOL_CALLS_PER_TURN = 8;
/** Bir turda en fazla bu kadar yazma doğrudan uygulanır; fazlası onay kartına düşer. */
export const MAX_DIRECT_WRITES_PER_TURN = 5;
/**
 * Sunucu aracı döngüsü (web araması) duraklarsa (`pause_turn`) tur en fazla bu kadar kez devam ettirilir. Her devam bir
 * model isteğidir ve `MAX_MODEL_REQUESTS_PER_TURN` bütçesinden düşer.
 */
export const MAX_PAUSE_CONTINUATIONS = 2;

/** Onay kartı bu süre geçerlidir; sonra `expired` sayılır (tembel: satır okunurken). */
export const APPROVAL_TTL_MS = 30 * 60 * 1000;
/** Uygulanan eylem bu süre boyunca geri alınabilir. */
export const UNDO_TTL_MS = 24 * 60 * 60 * 1000;
/**
 * `running` / `undoing` durumunda bu süreden uzun kalan satır yarıda kalmış sayılır (sunucu işlevi öldü, `finish`
 * yazılamadı). Görünümde `failed` / `undo_failed` ve `interrupted` koduyla gösterilir; yeniden çalıştırılmaz.
 */
export const STALE_RUNNING_MS = 5 * 60 * 1000;

/** Aracın `timeoutMs` vermediği her aşamanın (prepare, run, execute, undo) zaman aşımı. */
export const DEFAULT_TOOL_TIMEOUT_MS = 10_000;
/** Modele dönen tek `tool_result` metninin üst sınırı; aşan sonuç `result_too_large` hatasına çevrilir. */
export const MAX_TOOL_RESULT_CHARS = 16_000;
/**
 * `ai_tool_calls` JSON sütunlarına (args, preview, result, undo) yazılan değerin UTF-8 JSON metni olarak üst sınırı.
 * DB sınırı `pg_column_size <= 8192` bayttır; jsonb ikili biçiminin ek yükü için pay bırakılır.
 */
export const MAX_STORED_JSON_BYTES = 6_000;

/** Anthropic araç adı kuralı (bu projede yalnız küçük harf ve alt çizgi). */
export const TOOL_NAME_PATTERN = /^[a-z_]{1,64}$/;

/**
 * Anthropic strict tool use sınırları (istek başına, bütün strict şemaların toplamı).
 * Kaynak: https://platform.claude.com/docs/en/build-with-claude/structured-outputs ("Explicit limits").
 */
export const STRICT_TOOL_LIMITS = {
  /** `strict: true` araç sayısı. */
  tools: 20,
  /** `required` içinde olmayan parametre sayısı (iç içe nesneler dahil). */
  optionalParams: 24,
  /** `anyOf` ya da tip dizisi (`["string","null"]`) kullanan parametre sayısı. */
  unionParams: 16,
} as const;

/** Strict şemada izin verilen `format` değerleri; diğerleri 400 döner. */
export const STRICT_STRING_FORMATS = [
  "date-time",
  "time",
  "date",
  "duration",
  "email",
  "hostname",
  "uri",
  "ipv4",
  "ipv6",
  "uuid",
] as const;

/**
 * Yürütücünün kendi ürettiği hata kodları. Araçlar kendi kısa kodlarını da kullanabilir (`not_found`, `stale_record`
 * gibi); kod snake_case ve kısa olmalı, mesaj kısa Türkçe ve ham DB/sağlayıcı metni içermemelidir.
 */
export const TOOL_ERROR = {
  unknownTool: "unknown_tool",
  unavailable: "tool_unavailable",
  invalidInput: "invalid_input",
  unknownRef: "unknown_ref",
  notFound: "not_found",
  staleRecord: "stale_record",
  turnLimit: "turn_limit_reached",
  timeout: "timeout",
  failed: "tool_failed",
  resultTooLarge: "result_too_large",
  storeFailed: "action_store_failed",
  missingAnchor: "missing_action_anchor",
  expired: "expired",
  undoExpired: "undo_expired",
  notUndoable: "not_undoable",
  versionMismatch: "tool_version_mismatch",
  invalidStoredArgs: "invalid_stored_args",
  interrupted: "interrupted",
  previousAttemptUnknown: "previous_attempt_unknown",
} as const;

export type ToolErrorCode = (typeof TOOL_ERROR)[keyof typeof TOOL_ERROR];
