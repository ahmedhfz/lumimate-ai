// `ai_tool_calls` eylem deposu: RPC sarmalayıcıları, okuma sorguları ve satır → `ActionView` dönüşümü (sunucu tarafı).
//
// Durum geçişleri yalnız RPC'lerle yapılır (migration `20261111160000_create_ai_tool_calls.sql`):
//   ai_record_tool_call  : yeni satır (`pending` onay kartı ya da `running` doğrudan yazma). Sohbet ve kullanıcı mesajı
//                          zorunludur. Aynı mesaj + parmak izi için etkin satır varsa 23505. Her çağrıda çağıranın
//                          bitmiş satırlarındaki `args`/`undo` silinir, süresi geçmiş kart `expired` olarak yazılır.
//   ai_claim_tool_call   : atomik sahiplenme; boş küme = durum değişti (çift tıklama) YA DA süre doldu (kart ya da geri
//                          alma penceresi; DB saati) (pending→running|rejected, applied|undo_failed→undoing; kararda
//                          `decided_at`, geri alma başında `undo_started_at` yazılır)
//   ai_finish_tool_call  : running→applied|failed, undoing→undone|undo_failed (undo_failed'da undo korunur)
//   ai_link_tool_calls   : kullanıcı mesajının eylemlerini asistan cevabına bağlar
// Kullanıcı kendi satırlarını `select` edebilir (RLS); okumalar ayrıca `user_id` ile süzülür.
// JSON sütunları DB'de 8192 bayt ile sınırlıdır; yürütücü yazmadan önce `MAX_STORED_JSON_BYTES` ile sınırlar.
//
// Ham içerik kuralı: `preview` ve `result` (model sonucu + varsa uygulanan sonucun kart özeti) kısa özettir; harici
// metnin tamamı saklanmaz. İstisna bağlantı kartıdır (WhatsApp taslağı): `preview.clientLink` kullanıcının
// göndereceği metnin tamamını ve alıcı numarasını taşır (kart bunu gösterir; satır kullanıcıya ait ve RLS'li, sohbetle
// birlikte silinir). DB hata mesajı yalnız sunucu konsoluna (kod + mesaj) yazılır, çağırana `action_store_failed` döner.

import { TOOL_ERROR } from "./constants.ts";
import {
  effectiveActionStatus,
  isActionStatus,
  type ActionDiffRow,
  type ActionMode,
  type ActionPreview,
  type ActionResultCard,
  type ActionStatus,
  type ActionView,
  type ToolDomain,
} from "./action-view.ts";
import { parseClientLink } from "./client-link.ts";
import { parseRefBindings, type RefBinding } from "./refs.ts";
import { fail, ok, type Json, type Result, type ToolDb } from "./types.ts";

/** `Database["public"]["Tables"]["ai_tool_calls"]["Row"]`, `risk` ve `status` daraltılmış haliyle. */
export type ToolCallRow = {
  id: string;
  user_id: string;
  thread_id: string;
  user_message_id: string;
  assistant_message_id: string | null;
  provider_tool_use_id: string | null;
  tool_name: string;
  tool_version: number;
  risk: ActionMode;
  status: ActionStatus;
  fingerprint: string;
  /** Bitmiş satırda DB tarafından silinir (null). */
  args: Json | null;
  preview: Json;
  result: Json | null;
  undo: Json | null;
  error_code: string | null;
  expires_at: string | null;
  undo_expires_at: string | null;
  created_at: string;
  decided_at: string | null;
  applied_at: string | null;
  /** Son geri alma denemesinin başladığı an (`applied | undo_failed → undoing`; DB saati). */
  undo_started_at: string | null;
  undone_at: string | null;
};

/** Bir mesaj/sohbet için okunacak en fazla satır (kartlar). */
const MAX_ROWS_PER_QUERY = 200;

/** `preview` sütununda saklanan biçim: kart özeti + istemcinin yenileyeceği alan. */
export type StoredPreview = ActionPreview & { domain: ToolDomain };

/**
 * `result` sütununda saklanan biçim: modele dönen sonuç, içindeki takma adların gerçek kimlik bağları ve varsa
 * uygulanan sonucun kart özeti (`card`; yürütücü sınırlar, uygulanmış kartta önizlemenin üstüne konur).
 */
export type StoredResult = { model: Json; refs: RefBinding[]; card?: ActionResultCard };

type StoreError = { code?: string; message?: string };

function storeFailure(operation: string, error: StoreError | null) {
  console.error(`[ai-tools] store.${operation}_failed`, error?.code ?? "", error?.message ?? "");
  return fail(TOOL_ERROR.storeFailed, "İşlem kaydı okunamadı ya da yazılamadı.");
}

/** Benzersizlik ihlali (aynı mesaj + parmak izi için etkin satır zaten var): yürütücü mevcut satırı yeniden okur. */
export const DUPLICATE_TOOL_CALL = "duplicate_tool_call";

// ---------------------------------------------------------------------------------------------------------------------
// Satır okuma (savunmacı)
// ---------------------------------------------------------------------------------------------------------------------

const nullableString = (value: unknown) => (typeof value === "string" ? value : null);

export function parseToolCallRow(value: unknown): ToolCallRow | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;

  if (
    typeof row.id !== "string" ||
    typeof row.user_id !== "string" ||
    typeof row.thread_id !== "string" ||
    typeof row.user_message_id !== "string" ||
    typeof row.tool_name !== "string" ||
    typeof row.fingerprint !== "string" ||
    typeof row.created_at !== "string" ||
    !isActionStatus(row.status) ||
    (row.risk !== "direct" && row.risk !== "approval")
  ) {
    return null;
  }

  return {
    id: row.id,
    user_id: row.user_id,
    thread_id: row.thread_id,
    user_message_id: row.user_message_id,
    assistant_message_id: nullableString(row.assistant_message_id),
    provider_tool_use_id: nullableString(row.provider_tool_use_id),
    tool_name: row.tool_name,
    tool_version: typeof row.tool_version === "number" ? row.tool_version : 0,
    risk: row.risk,
    status: row.status,
    fingerprint: row.fingerprint,
    args: (row.args ?? null) as Json,
    preview: (row.preview ?? null) as Json,
    result: (row.result ?? null) as Json | null,
    undo: (row.undo ?? null) as Json | null,
    error_code: nullableString(row.error_code),
    expires_at: nullableString(row.expires_at),
    undo_expires_at: nullableString(row.undo_expires_at),
    created_at: row.created_at,
    decided_at: nullableString(row.decided_at),
    applied_at: nullableString(row.applied_at),
    undo_started_at: nullableString(row.undo_started_at),
    undone_at: nullableString(row.undone_at),
  };
}

/** RPC `returns ai_tool_calls` nesne, `returns setof` dizi döner; ikisi de kabul edilir. */
function firstRow(data: unknown): ToolCallRow | null {
  return parseToolCallRow(Array.isArray(data) ? data[0] : data);
}

function rowList(data: unknown): ToolCallRow[] {
  return (Array.isArray(data) ? data : []).flatMap((item) => {
    const row = parseToolCallRow(item);
    return row ? [row] : [];
  });
}

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

function parseDiff(value: unknown): ActionDiffRow[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const rows = value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const { label, before, after } = item as Record<string, unknown>;
    if (typeof label !== "string") return [];
    return [{ label, before: nullableString(before), after: nullableString(after) }];
  });
  return rows.length > 0 ? rows : undefined;
}

const DOMAINS: readonly ToolDomain[] = ["tasks", "nutrition", "calendar", "messaging", "memory"];

export function parseStoredPreview(value: unknown): StoredPreview | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const preview = value as Record<string, unknown>;
  if (typeof preview.title !== "string" || !DOMAINS.includes(preview.domain as ToolDomain)) return null;

  const diff = parseDiff(preview.diff);
  const clientLink = parseClientLink(preview.clientLink);
  return {
    title: preview.title,
    lines: isStringArray(preview.lines) ? preview.lines : [],
    ...(diff ? { diff } : {}),
    warnings: isStringArray(preview.warnings) ? preview.warnings : [],
    undoable: preview.undoable === true,
    domain: preview.domain as ToolDomain,
    ...(clientLink ? { clientLink } : {}),
  };
}

/** Saklanan kart özeti (savunmacı): yalnız metin alanları; boşsa null. */
export function parseResultCard(value: unknown): ActionResultCard | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const card = value as Record<string, unknown>;
  const parsed: ActionResultCard = {
    ...(typeof card.title === "string" && card.title.trim() ? { title: card.title } : {}),
    ...(isStringArray(card.lines) ? { lines: card.lines } : {}),
    ...(isStringArray(card.warnings) ? { warnings: card.warnings } : {}),
  };
  return Object.keys(parsed).length > 0 ? parsed : null;
}

export function parseStoredResult(value: unknown): StoredResult | null {
  if (!value || typeof value !== "object" || Array.isArray(value) || !("model" in value)) return null;
  const stored = value as Record<string, unknown>;
  const card = parseResultCard(stored.card);
  return { model: (stored.model ?? null) as Json, refs: parseRefBindings(stored.refs), ...(card ? { card } : {}) };
}

// ---------------------------------------------------------------------------------------------------------------------
// RPC sarmalayıcıları
// ---------------------------------------------------------------------------------------------------------------------

export type RecordToolCallInput = {
  threadId: string;
  /** Kayıtlı `role = 'user'` mesajı; RPC mesajın bu sohbette ve çağırana ait olduğunu denetler. */
  userMessageId: string;
  providerToolUseId: string | null;
  toolName: string;
  toolVersion: number;
  /** Verilen karar (aracın beyanı değil): `direct` hemen uygulanır, `approval` kart bekler. */
  risk: ActionMode;
  status: "pending" | "running";
  fingerprint: string;
  args: Json;
  preview: StoredPreview;
  /** Yalnız `pending` için: kartın son geçerlilik anı (ISO). */
  expiresAt: string | null;
};

export async function recordToolCall(db: ToolDb, input: RecordToolCallInput): Promise<Result<ToolCallRow>> {
  const { data, error } = await db.rpc("ai_record_tool_call", {
    p_thread_id: input.threadId,
    p_user_message_id: input.userMessageId,
    p_provider_tool_use_id: input.providerToolUseId,
    p_tool_name: input.toolName,
    p_tool_version: input.toolVersion,
    p_risk: input.risk,
    p_status: input.status,
    p_fingerprint: input.fingerprint,
    p_args: input.args,
    p_preview: input.preview,
    p_expires_at: input.expiresAt,
  });

  if (error?.code === "23505") return fail(DUPLICATE_TOOL_CALL, "Bu işlem bu mesaj için zaten kayıtlı.");
  if (error) return storeFailure("record", error);
  const row = firstRow(data);
  return row ? ok(row) : storeFailure("record", { message: "empty response" });
}

/**
 * Atomik sahiplenme. `ok(null)`: satır `from` durumunda değildi (çift tıklama, başka sekme) ya da DB saatine göre süresi
 * doldu (kart / geri alma penceresi). Ayırt etmek için satır yeniden okunur (yürütücü yapar).
 */
export async function claimToolCall(
  db: ToolDb,
  id: string,
  from: ActionStatus,
  to: ActionStatus,
): Promise<Result<ToolCallRow | null>> {
  const { data, error } = await db.rpc("ai_claim_tool_call", { p_id: id, p_from: from, p_to: to });
  if (error) return storeFailure("claim", error);
  return ok(firstRow(data));
}

export type FinishToolCallInput = {
  status: "applied" | "failed" | "undone" | "undo_failed";
  result?: Json | null;
  undo?: Json | null;
  errorCode?: string | null;
  undoExpiresAt?: string | null;
};

export async function finishToolCall(db: ToolDb, id: string, input: FinishToolCallInput): Promise<Result<ToolCallRow>> {
  const { data, error } = await db.rpc("ai_finish_tool_call", {
    p_id: id,
    p_status: input.status,
    p_result: input.result ?? null,
    p_undo: input.undo ?? null,
    p_error_code: input.errorCode ?? null,
    p_undo_expires_at: input.undoExpiresAt ?? null,
  });

  if (error) return storeFailure("finish", error);
  const row = firstRow(data);
  return row ? ok(row) : storeFailure("finish", { message: "empty response" });
}

/** Döngü asistan cevabını kaydettikten sonra çağırır: o kullanıcı mesajının eylemleri cevaba bağlanır. */
export async function linkToolCalls(db: ToolDb, userMessageId: string, assistantMessageId: string): Promise<Result<number>> {
  const { data, error } = await db.rpc("ai_link_tool_calls", {
    p_user_message_id: userMessageId,
    p_assistant_message_id: assistantMessageId,
  });
  if (error) return storeFailure("link", error);
  return ok(typeof data === "number" ? data : 0);
}

// ---------------------------------------------------------------------------------------------------------------------
// Okumalar
// ---------------------------------------------------------------------------------------------------------------------

export async function readToolCall(db: ToolDb, userId: string, id: string): Promise<Result<ToolCallRow | null>> {
  const { data, error } = await db.from("ai_tool_calls").select("*").eq("user_id", userId).eq("id", id).maybeSingle();
  if (error) return storeFailure("read", error);
  return ok(parseToolCallRow(data));
}

/** Aynı kullanıcı mesajı altında aynı parmak izli satırlar, en yeniden eskiye. */
export async function listToolCallsByFingerprint(
  db: ToolDb,
  userId: string,
  userMessageId: string,
  fingerprint: string,
): Promise<Result<ToolCallRow[]>> {
  const { data, error } = await db
    .from("ai_tool_calls")
    .select("*")
    .eq("user_id", userId)
    .eq("user_message_id", userMessageId)
    .eq("fingerprint", fingerprint)
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) return storeFailure("list_fingerprint", error);
  return ok(rowList(data));
}

/**
 * Sohbet geçmişi için bir sohbetin eylemleri, eskiden yeniye (kartlar `user_message_id`/`assistant_message_id` ile
 * eşlenir). Sınırı aşan uzun sohbette EN YENİ `MAX_ROWS_PER_QUERY` satır okunur (azalan sırayla alınıp çevrilir):
 * düşen kartlar en eskilerdir, kullanıcının yeni gördüğü kartlar değil.
 */
export async function listToolCallsForThread(db: ToolDb, userId: string, threadId: string): Promise<Result<ToolCallRow[]>> {
  const { data, error } = await db
    .from("ai_tool_calls")
    .select("*")
    .eq("user_id", userId)
    .eq("thread_id", threadId)
    .order("created_at", { ascending: false })
    .limit(MAX_ROWS_PER_QUERY);
  if (error) return storeFailure("list_thread", error);
  return ok(rowList(data).reverse());
}

// ---------------------------------------------------------------------------------------------------------------------
// Satır → kart
// ---------------------------------------------------------------------------------------------------------------------

function isFuture(iso: string | null, now: Date) {
  if (!iso) return false;
  const time = Date.parse(iso);
  return Number.isFinite(time) && time > now.getTime();
}

/**
 * Satırın bu duruma girdiği an: `running` için karar (onay) ya da kayıt anı, `undoing` için geri almanın başladığı an
 * (`undo_started_at`, sahiplenmede DB yazar). Sütun boş gelirse (beklenmez; DB kısıtı `undoing`'de zorunlu tutar) en geç
 * bilinen an alt sınır olarak kullanılır (bkz. `effectiveActionStatus`).
 */
function stateSince(row: ToolCallRow): string {
  if (row.status === "undoing") return row.undo_started_at ?? row.applied_at ?? row.decided_at ?? row.created_at;
  return row.decided_at ?? row.created_at;
}

/** Satırın etkin durumu (süresi geçmiş kart `expired`, yarıda kalmış `running` → `failed`, `undoing` → `undo_failed`). */
export function effectiveRowStatus(row: ToolCallRow, now: Date) {
  return effectiveActionStatus({ status: row.status, expiresAt: row.expires_at, runningSince: stateSince(row) }, now);
}

/**
 * Satır şu an geri alınabilir mi (yük var, araç izin verdi, durum uygun, süre dolmadı). Yarıda kalmış geri alma
 * yeniden denenemez: DB `undoing`'den sahiplenmeye izin vermez.
 */
export function isRowUndoable(row: ToolCallRow, now: Date): boolean {
  const preview = parseStoredPreview(row.preview);
  const { status, interrupted } = effectiveRowStatus(row, now);
  return (
    row.undo !== null &&
    preview?.undoable === true &&
    !interrupted &&
    (status === "applied" || status === "undo_failed") &&
    isFuture(row.undo_expires_at, now)
  );
}

/** Eylem uygulandı (ve belki geri alındı): kartta uygulanan sonucun özeti (varsa) gösterilir. */
const RESULT_STATUSES = new Set<ActionStatus>(["applied", "undoing", "undone", "undo_failed"]);

export function toActionView(row: ToolCallRow, now: Date): ActionView {
  // Önizleme her zaman yürütücü tarafından yazılır; okunamazsa kart en azından aracı ve durumu gösterir.
  const preview = parseStoredPreview(row.preview) ?? {
    title: row.tool_name,
    lines: [],
    warnings: [],
    undoable: false,
    domain: "tasks" as ToolDomain,
  };
  const { status, interrupted } = effectiveRowStatus(row, now);
  const errorCode =
    status === "failed" || status === "undo_failed"
      ? (interrupted ? TOOL_ERROR.interrupted : row.error_code) ?? undefined
      : undefined;
  // Uygulanan sonucun özeti önizlemenin üstüne konur; uyarılar artık sonucun uyarılarıdır (önizlemeninkiler karar
  // öncesine aitti).
  const card = RESULT_STATUSES.has(status) ? (parseStoredResult(row.result)?.card ?? null) : null;

  return {
    id: row.id,
    tool: row.tool_name,
    domain: preview.domain,
    risk: row.risk,
    status,
    title: card?.title ?? preview.title,
    lines: card?.lines ?? preview.lines,
    ...(preview.diff ? { diff: preview.diff } : {}),
    warnings: card ? (card.warnings ?? []) : preview.warnings,
    undoable: isRowUndoable(row, now),
    ...(row.undo !== null && row.undo_expires_at ? { undoExpiresAt: row.undo_expires_at } : {}),
    ...(row.risk === "approval" && row.expires_at ? { expiresAt: row.expires_at } : {}),
    ...(errorCode ? { errorCode } : {}),
    ...(card ? { resultSummary: true as const } : {}),
    ...(preview.clientLink ? { clientLink: preview.clientLink } : {}),
  };
}
