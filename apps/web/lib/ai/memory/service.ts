// Bellek belgesinin sunucu işlemleri: durum okuma, eski kayıtların tek seferlik taşınması, revizyon planı (model +
// deterministik korumalar), planın sürüm denetimli yazılması, geri alma, Ayarlar'dan düzenleme ve geri yükleme.
// Yazmalar kullanıcının oturumuyla RPC'lerden geçer (store.ts); model çağrıları ai_logs'a içerik olmadan yazılır.

import { createHash } from "node:crypto";
import { createAIChatLog } from "../ai-logger.ts";
import { describeProviderError } from "../anthropic-client.ts";
import { describeNutritionFailure, runStructuredNutritionRequest } from "../nutrition/common.ts";
import type { ToolDb } from "../tools/types.ts";
import {
  MEMORY_HARD_LIMIT,
  MEMORY_REVISION_LINE_MAX,
  cleanMemoryLine,
  diffMemoryLines,
  formatMemoryDocument,
  isMemorySection,
  memoryLineKey,
  orderMemoryLines,
  parseMemoryDocument,
  parseStoredMemory,
  type MemoryChange,
  type MemoryLine,
  type MemorySection,
} from "./document.ts";
import { checkMemoryText, containsSecret, foldForMatch, userAskedToForget } from "./guards.ts";
import {
  MEMORY_MIGRATION_PROMPT_VERSION,
  buildMigratedLines,
  buildMigrationInput,
  buildMigrationRequest,
  rawLegacyLines,
  validateMigrationReply,
} from "./legacy.ts";
import { memoryModelProvider } from "./model.ts";
import {
  MEMORY_REVISION_PROMPT_VERSION,
  applyRevision,
  buildRevisionInput,
  buildRevisionRequest,
  getMemoryModel,
  validateRevisionReply,
  type MemoryNote,
  type RevisionOutcome,
  type RevisionRejection,
} from "./revision.ts";
import {
  claimMemoryRevision,
  readLegacyMemories,
  readMemoryDocumentRow,
  readMemoryRevision,
  saveMemoryDocument,
  type LegacyMemory,
  type MemorySource,
  type StoreResult,
} from "./store.ts";

const CHAT_ROUTE = "/api/ai/chat";
const MEMORY_ROUTE = "/api/ai/memory";

export type MemoryState = {
  /** Belgenin metni (taşıma bekliyorsa eski kayıtların ham görünümü). */
  content: string;
  lines: MemoryLine[];
  version: number;
  enabled: boolean;
  /** Eski satır satır kayıtlar henüz belgeye taşınmadı (içerik onların ham görünümüdür). */
  needsMigration: boolean;
  legacy: LegacyMemory[];
  updatedAt: string | null;
};

// =====================================================================================================================
// Okuma ve taşıma
// =====================================================================================================================

/** Belgenin güncel durumu. Taşınmamış eski kayıt varsa içerik onların ham görünümüdür (bilgi modele eksiksiz gider). */
export async function loadMemoryState(db: ToolDb, userId: string): Promise<StoreResult<MemoryState>> {
  const row = await readMemoryDocumentRow(db, userId);
  if (!row.ok) return row;

  const base = {
    version: row.value?.version ?? 0,
    enabled: row.value?.enabled ?? true,
    updatedAt: row.value?.updatedAt ?? null,
  };

  if (row.value?.legacyMigrated) {
    const lines = parseStoredMemory(row.value.content);
    return { ok: true, value: { ...base, content: formatMemoryDocument(lines), lines, needsMigration: false, legacy: [] } };
  }

  const legacy = await readLegacyMemories(db, userId);
  if (!legacy.ok) return legacy;
  if (legacy.value.length === 0) {
    const lines = parseStoredMemory(row.value?.content ?? "");
    return { ok: true, value: { ...base, content: formatMemoryDocument(lines), lines, needsMigration: false, legacy: [] } };
  }

  const lines = rawLegacyLines(legacy.value);
  return { ok: true, value: { ...base, content: formatMemoryDocument(lines), lines, needsMigration: true, legacy: legacy.value } };
}

type ModelCallOptions = { now: Date; signal?: AbortSignal; threadId?: string | null };

/**
 * Eski kayıtları bir kez belgeye taşır (gerekmiyorsa durumu döner). Model çağrılamazsa kayıtlar ham taşınır; eşzamanlı
 * başka bir taşıma önce yazdıysa (çakışma) onun sonucu okunur. Kayıt hiçbir durumda düşmez (legacy.ts).
 */
export async function ensureMemoryMigrated(db: ToolDb, userId: string, options: ModelCallOptions): Promise<StoreResult<MemoryState>> {
  const state = await loadMemoryState(db, userId);
  if (!state.ok || !state.value.needsMigration) return state;

  const records = state.value.legacy;
  const startedAt = Date.now();
  const client = memoryModelProvider.create();
  const model = getMemoryModel();
  let reply: ReturnType<typeof buildMigratedLines> | null = null;
  let log: Parameters<typeof createAIChatLog>[0] | null = null;

  if (client) {
    try {
      const outcome = await runStructuredNutritionRequest(
        client,
        buildMigrationRequest(model, buildMigrationInput(records, options.now)),
        validateMigrationReply,
        options.signal,
      );
      if (outcome.status === "ok") {
        reply = buildMigratedLines(records, outcome.data);
        log = migrationLog(db, userId, { model: outcome.model, ...outcome.tokenUsage, success: true, startedAt, added: reply.lines.length });
      } else {
        const failure = describeNutritionFailure(outcome);
        log = migrationLog(db, userId, { model: outcome.model, ...outcome.tokenUsage, success: false, startedAt, errorType: failure.errorType });
      }
    } catch (error) {
      const failure = describeProviderError(error);
      console.error(`[ai-memory] migration.${failure.errorType}`, failure.status ?? "");
      log = migrationLog(db, userId, { model, success: false, startedAt, errorType: failure.errorType });
    }
  } else {
    log = migrationLog(db, userId, { model: null, success: false, startedAt, errorType: "missing_provider_config" });
  }

  const migrated = reply ?? buildMigratedLines(records, null);
  const content = formatMemoryDocument(migrated.lines);
  const saved = await saveMemoryDocument(db, {
    expectedVersion: state.value.version,
    content,
    changes: diffMemoryLines([], migrated.lines),
    source: "migration",
  });
  if (log) await createAIChatLog(log);

  if (!saved.ok) {
    // Başka bir istek (ikinci sekme) önce taşıdı: onun sonucu okunur.
    if (saved.code === "conflict" || saved.code === "migration_required") return loadMemoryState(db, userId);
    return saved;
  }
  return {
    ok: true,
    value: { ...state.value, content, lines: migrated.lines, version: saved.value.version, needsMigration: false, legacy: [] },
  };
}

function migrationLog(
  db: ToolDb,
  userId: string,
  fields: {
    model: string | null;
    success: boolean;
    startedAt: number;
    errorType?: string;
    added?: number;
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
  },
): Parameters<typeof createAIChatLog>[0] {
  return {
    supabase: db,
    userId,
    route: MEMORY_ROUTE,
    routeType: "memory_migration",
    model: fields.model,
    promptVersion: MEMORY_MIGRATION_PROMPT_VERSION,
    inputTokens: fields.inputTokens,
    outputTokens: fields.outputTokens,
    totalTokens: fields.totalTokens,
    latencyMs: Math.max(0, Date.now() - fields.startedAt),
    success: fields.success,
    errorType: fields.errorType ?? null,
    ...(fields.added !== undefined ? { memoryAdds: fields.added, memoryReplaces: 0, memoryDeletes: 0 } : {}),
  };
}

// =====================================================================================================================
// Revizyon planı
// =====================================================================================================================

/** Bir satırın kimliği (saklanan işlemde metnin kendisi yerine; DB'ye küçük yük). */
export function memoryLineHash(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

/** Saklanan (ai_tool_calls.args) değişiklik: hedef satır metniyle değil özetiyle anılır. */
export type StoredMemoryChange = {
  kind: "add" | "replace" | "delete";
  section: MemorySection;
  /** Değiştirilen/silinen satırın özeti (`memoryLineHash`); eklemede null. */
  target: string | null;
  /** Yeni metin; silmede null. */
  text: string | null;
};

export type RevisionPlan =
  | {
      kind: "changes";
      baseVersion: number;
      changes: MemoryChange[];
      stored: StoredMemoryChange[];
      summary: string;
    }
  | { kind: "no_change"; message: string }
  | { kind: "error"; code: MemoryErrorCode; message: string };

export type MemoryErrorCode =
  | "memory_disabled"
  | "memory_daily_limit"
  | "memory_secret"
  | "memory_unsupported"
  | "memory_rejected"
  | "memory_too_long"
  | "memory_unavailable";

export const MEMORY_ERROR_MESSAGES: Record<MemoryErrorCode, string> = {
  memory_disabled: "Bellek kapalı; kullanıcı Ayarlar › AI'dan açabilir.",
  memory_daily_limit: "Bugünkü bellek güncelleme sınırına ulaşıldı; yarın yeniden denenebilir.",
  memory_secret: "Şifre, kart ya da kimlik numarası, API anahtarı gibi bilgiler belleğe yazılmaz.",
  memory_unsupported: "Bilgi kullanıcının kendi mesajlarında dayanağı olmadığı için belleğe yazılmadı.",
  memory_rejected: "Bellek değişikliği bellek kurallarına uymadığı için yapılmadı.",
  memory_too_long: "Bellek dolu; önce Ayarlar'dan bazı satırları silmek ya da kısaltmak gerekiyor.",
  memory_unavailable: "Bellek şu an güncellenemedi; biraz sonra yeniden denenebilir.",
};

function planError(code: MemoryErrorCode): RevisionPlan {
  return { kind: "error", code, message: MEMORY_ERROR_MESSAGES[code] };
}

function rejectionCode(reason: RevisionRejection): MemoryErrorCode {
  if (reason === "secret") return "memory_secret";
  if (reason === "unsupported" || reason === "not_grounded") return "memory_unsupported";
  if (reason === "document_too_long") return "memory_too_long";
  return "memory_rejected";
}

export type PlanRevisionInput = {
  db: ToolDb;
  userId: string;
  now: Date;
  signal?: AbortSignal;
  threadId?: string | null;
  notes: readonly MemoryNote[];
  /** Kullanıcının bu turda modele giden kendi mesajları (dayanak; TurnState.userTexts). */
  userTexts: readonly string[];
  /** Açık komut ("Bunu hatırla: …", "… unut"): kullanıcının kendi sözü; model çağrılamazsa deterministik yol. */
  command: "remember" | "forget" | null;
};

/**
 * Revizyonu hazırlar ama yazmaz: taşıma (gerekirse) → kapalı bellek → günlük hak → model → deterministik uygulama.
 * Sonuç ya uygulanacak değişiklikler (sohbet aracının `args`'ı) ya "değişiklik yok" ya da kısa kodlu hata.
 */
export async function planMemoryRevision(input: PlanRevisionInput): Promise<RevisionPlan> {
  const { db, userId, command } = input;
  const state = await ensureMemoryMigrated(db, userId, { now: input.now, signal: input.signal, threadId: input.threadId });
  if (!state.ok) return planError("memory_unavailable");
  if (!state.value.enabled) return planError("memory_disabled");

  // Açık "hatırla" komutu sır taşıyorsa modele hiç gidilmez (hak da harcanmaz).
  if (command === "remember" && input.notes.some((note) => containsSecret(note.note))) return planError("memory_secret");

  const claim = await claimMemoryRevision(db);
  if (!claim.ok) return planError("memory_unavailable");
  if (!claim.value.allowed) return planError("memory_daily_limit");

  const lines = state.value.lines;
  const forgetAllowed =
    command === "forget" || (input.notes.some((note) => note.action === "forget") && userAskedToForget(input.userTexts));
  const startedAt = Date.now();
  const client = memoryModelProvider.create();
  const model = getMemoryModel();
  let outcome: RevisionOutcome | null = null;
  let summary = "";
  let logFields: RevisionLogFields;

  if (client) {
    try {
      const reply = await runStructuredNutritionRequest(
        client,
        buildRevisionRequest(
          model,
          buildRevisionInput({ lines, notes: input.notes, userTexts: input.userTexts, explicit: command !== null, now: input.now }),
        ),
        validateRevisionReply,
        input.signal,
      );
      if (reply.status === "ok") {
        outcome = applyRevision({ lines, ops: reply.data.ops, userTexts: input.userTexts, forgetAllowed });
        summary = reply.data.summary;
        logFields = { model: reply.model, ...reply.tokenUsage, outcome };
      } else {
        logFields = { model: reply.model, ...reply.tokenUsage, errorType: describeNutritionFailure(reply).errorType };
      }
    } catch (error) {
      const failure = describeProviderError(error);
      console.error(`[ai-memory] revision.${failure.errorType}`, failure.status ?? "");
      logFields = { model, errorType: failure.errorType };
    }
  } else {
    logFields = { model: null, errorType: "missing_provider_config" };
  }

  // Model yoksa ya da cevabı kullanılamadıysa: açık komut deterministik yoldan yürür (bugünkü davranış), sohbet aracı
  // "kullanılamıyor" döner.
  if (!outcome && command) {
    const note = input.notes[0]?.note ?? "";
    outcome = command === "remember" ? fallbackRemember(lines, note) : fallbackForget(lines, note);
    summary = "";
    logFields = { ...logFields, outcome, fallback: true };
  }

  await createAIChatLog(revisionLog(db, userId, input.threadId ?? null, startedAt, logFields));

  if (!outcome) return planError("memory_unavailable");
  if (outcome.status === "rejected") return planError(rejectionCode(outcome.reason));
  if (outcome.status === "no_change") {
    return { kind: "no_change", message: summary || (command === "forget" ? "Bellekte buna uyan bir bilgi yok." : "Bu bilgi bellekte zaten var.") };
  }
  return {
    kind: "changes",
    baseVersion: state.value.version,
    changes: outcome.changes,
    stored: outcome.changes.map((change) => ({
      kind: change.kind,
      section: change.section,
      target: change.before === null ? null : memoryLineHash(change.before),
      text: change.after,
    })),
    summary: summary || defaultSummary(outcome.changes),
  };
}

type RevisionLogFields = {
  model: string | null;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  errorType?: string;
  outcome?: RevisionOutcome;
  fallback?: boolean;
};

function revisionLog(
  db: ToolDb,
  userId: string,
  threadId: string | null,
  startedAt: number,
  fields: RevisionLogFields,
): Parameters<typeof createAIChatLog>[0] {
  const outcome = fields.outcome;
  const changes = outcome?.status === "applied" ? outcome.changes : [];
  const count = (kind: MemoryChange["kind"]) => changes.filter((change) => change.kind === kind).length;
  const rejected = outcome?.status === "rejected" ? `memory_rejected_${outcome.reason}` : null;
  return {
    supabase: db,
    userId,
    threadId,
    route: CHAT_ROUTE,
    routeType: "memory_revision",
    model: fields.model,
    promptVersion: fields.fallback ? `${MEMORY_REVISION_PROMPT_VERSION}+fallback` : MEMORY_REVISION_PROMPT_VERSION,
    inputTokens: fields.inputTokens,
    outputTokens: fields.outputTokens,
    totalTokens: fields.totalTokens,
    latencyMs: Math.max(0, Date.now() - startedAt),
    // Başarı: kullanılabilir bir sonuç çıktı (uygulanacak değişiklik ya da "değişiklik yok"). Red ve model hatası değil.
    success: Boolean(outcome) && !rejected,
    errorType: rejected ?? fields.errorType ?? null,
    ...(outcome ? { memoryAdds: count("add"), memoryReplaces: count("replace"), memoryDeletes: count("delete") } : {}),
  };
}

function defaultSummary(changes: readonly MemoryChange[]) {
  const added = changes.filter((change) => change.kind === "add").length;
  const removed = changes.filter((change) => change.kind === "delete").length;
  const replaced = changes.filter((change) => change.kind === "replace").length;
  if (removed > 0 && added + replaced === 0) return "Bellekten çıkarıldı.";
  if (replaced > 0 && added === 0) return "Bellekteki bilgi güncellendi.";
  return "Belleğe eklendi.";
}

// ---------------------------------------------------------------------------------------------------------------------
// Açık komutun deterministik yolu (model çağrılamadığında)
// ---------------------------------------------------------------------------------------------------------------------

const SECTION_KEYWORDS: [MemorySection, string[]][] = [
  ["İletişim", ["cevap", "direkt", "kisa", "uzun", "detay", "madde", "ton", "uslup", "emoji", "hitap"]],
  ["Sağlık", ["ilac", "hastalik", "tani", "tansiyon", "diyabet", "astim", "migren", "depresyon", "doktor", "tedavi"]],
  ["Beslenme", ["vegan", "vejetaryen", "alerji", "gluten", "laktoz", "kalori", "kahvalti", "yemek", "seker", "diyet"]],
  ["Kaçınılacaklar", ["istemiyorum", "sevmiyorum", "kacin", "olmasin", "kullanma", "tercih etmiyorum"]],
  ["Hedefler", ["hedef", "amac", "ogrenmek", "bitirmek", "kariyer", "uzun vadeli"]],
  ["Rutinler", ["her sabah", "her aksam", "her gun", "rutin", "aliskanlik", "yogun", "odaklan"]],
];

export function classifyMemorySection(text: string): MemorySection {
  const folded = foldForMatch(text);
  for (const [section, words] of SECTION_KEYWORDS) {
    if (words.some((word) => new RegExp(`(?<![\\p{L}])${word}`, "u").test(folded))) return section;
  }
  return "Tercihler";
}

function sentenceCase(text: string) {
  const clean = cleanMemoryLine(text).replace(/^["'`]+|["'`]+$/g, "").trim();
  return clean ? clean.charAt(0).toLocaleUpperCase("tr-TR") + clean.slice(1) : clean;
}

/** "Bunu hatırla: X" modelsiz: X olduğu gibi (ilk harf büyük) uygun bölüme eklenir; korumalar aynıdır. */
export function fallbackRemember(lines: readonly MemoryLine[], note: string): RevisionOutcome {
  const text = sentenceCase(note);
  const guard = checkMemoryText(text, MEMORY_REVISION_LINE_MAX);
  if (guard) return { status: "rejected", reason: guard };
  if (lines.some((line) => memoryLineKey(line.text) === memoryLineKey(text))) return { status: "no_change" };
  const section = classifyMemorySection(text);
  const next = orderMemoryLines([...lines, { section, text }]);
  if (formatMemoryDocument(next).length > MEMORY_HARD_LIMIT) return { status: "rejected", reason: "document_too_long" };
  return { status: "applied", lines: next, changes: [{ kind: "add", section, before: null, after: text }] };
}

const STOP_WORDS = new Set(["bunu", "sunu", "beni", "benim", "icin", "daha", "oldugunu", "sevdigimi", "tercih", "ediyorum", "ettigimi"]);

function matchTokens(text: string) {
  return foldForMatch(text)
    .split(" ")
    .filter((token) => token.length >= 3 && !STOP_WORDS.has(token));
}

/** Eski "unut" komutunun eşleşmesi: tam/içerme 1 ve 0,95; aksi halde ortak sözcük oranı (en az 2 ortak sözcük). */
function scoreMatch(line: string, query: string) {
  const a = foldForMatch(line);
  const b = foldForMatch(query);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.includes(b) || b.includes(a)) return 0.95;
  const lineTokens = new Set(matchTokens(line).map((token) => token.slice(0, 5)));
  const queryTokens = matchTokens(query).map((token) => token.slice(0, 5));
  const shared = queryTokens.filter((token) => lineTokens.has(token)).length;
  if (shared < 2) return 0;
  return shared / Math.min(lineTokens.size, queryTokens.length);
}

/** "X unut" modelsiz: tek ve açık eşleşen satır silinir; eşleşme yoksa ya da birden çok eşit eşleşme varsa değişiklik yok. */
export function fallbackForget(lines: readonly MemoryLine[], query: string): RevisionOutcome {
  const scored = lines
    .map((line, index) => ({ index, score: scoreMatch(line.text, query) }))
    .filter((item) => item.score >= 0.5)
    .sort((left, right) => right.score - left.score);
  const [best, second] = scored;
  if (!best || (second && second.score === best.score)) return { status: "no_change" };
  const removed = lines[best.index];
  return {
    status: "applied",
    lines: lines.filter((_, index) => index !== best.index),
    changes: [{ kind: "delete", section: removed.section, before: removed.text, after: null }],
  };
}

// =====================================================================================================================
// Yazma (sohbet aracının execute'u), geri alma, Ayarlar
// =====================================================================================================================

export type MemoryWriteResult =
  | { ok: true; version: number; changes: MemoryChange[]; lines: MemoryLine[] }
  | { ok: false; code: "stale" | "disabled" | "too_long" | "invalid" | "failed" | "missing_version"; message?: string };

/**
 * Saklanan değişiklikleri güncel belgeye uygular. Belge plandan sonra değiştiyse (ikinci sekme, aynı turda başka yazma)
 * değişiklikler hedef satırların metniyle yeniden eşlenir; hedef artık yoksa `stale`. Sürüm denetimli yazılır; çakışmada
 * bir kez yeniden okunup denenir.
 */
export async function applyStoredMemoryChanges(
  db: ToolDb,
  userId: string,
  input: { changes: readonly StoredMemoryChange[]; source: MemorySource; userMessageId?: string | null },
): Promise<MemoryWriteResult> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const state = await loadMemoryState(db, userId);
    if (!state.ok || state.value.needsMigration) return { ok: false, code: "failed" };
    if (!state.value.enabled && (input.source === "chat" || input.source === "explicit_command")) return { ok: false, code: "disabled" };

    const rebased = rebaseChanges(state.value.lines, input.changes);
    if (!rebased) return { ok: false, code: "stale" };
    const content = formatMemoryDocument(rebased.lines);
    if (content.length > MEMORY_HARD_LIMIT && content.length > state.value.content.length) return { ok: false, code: "too_long" };

    const saved = await saveMemoryDocument(db, {
      expectedVersion: state.value.version,
      content,
      changes: rebased.changes,
      source: input.source,
      userMessageId: input.userMessageId ?? null,
    });
    if (saved.ok) return { ok: true, version: saved.value.version, changes: rebased.changes, lines: rebased.lines };
    if (saved.code === "conflict") continue;
    if (saved.code === "disabled") return { ok: false, code: "disabled" };
    return { ok: false, code: saved.code === "invalid" ? "invalid" : "failed" };
  }
  return { ok: false, code: "stale" };
}

function rebaseChanges(
  lines: readonly MemoryLine[],
  changes: readonly StoredMemoryChange[],
): { lines: MemoryLine[]; changes: MemoryChange[] } | null {
  const next: (MemoryLine | null)[] = lines.map((line) => ({ ...line }));
  const touched = new Set<number>();
  const applied: MemoryChange[] = [];
  const added: MemoryLine[] = [];

  for (const change of changes) {
    if (!isMemorySection(change.section)) return null;
    if (change.kind === "add") {
      const text = change.text ? cleanMemoryLine(change.text) : "";
      if (!text) return null;
      // Aynı satır bu arada başka bir yazmayla eklendiyse yeniden eklenmez.
      if (lines.some((line) => memoryLineKey(line.text) === memoryLineKey(text))) continue;
      added.push({ section: change.section, text });
      applied.push({ kind: "add", section: change.section, before: null, after: text });
      continue;
    }
    const index = lines.findIndex((line, position) => !touched.has(position) && memoryLineHash(line.text) === change.target);
    if (index === -1) return null;
    touched.add(index);
    const original = lines[index];
    if (change.kind === "delete") {
      next[index] = null;
      applied.push({ kind: "delete", section: original.section, before: original.text, after: null });
    } else {
      const text = change.text ? cleanMemoryLine(change.text) : "";
      if (!text) return null;
      next[index] = { section: change.section, text };
      applied.push({ kind: "replace", section: change.section, before: original.text, after: text });
    }
  }

  if (applied.length === 0) return null;
  return {
    lines: orderMemoryLines([...next.filter((line): line is MemoryLine => line !== null), ...added]),
    changes: applied,
  };
}

/**
 * "Geri al": `version` hâlâ son sürümse önceki sürümün içeriği yeni bir sürüm olarak yazılır (kaynak `undo`). Arada
 * başka yazma olduysa `stale` (kullanıcı Ayarlar'daki geçmişten geri yükler). Yarıda kalmış ve yeniden denenen geri alma
 * idempotenttir: son sürüm zaten bu sürümün geri alınmasıysa başarı sayılır.
 */
export async function undoMemoryVersion(db: ToolDb, userId: string, version: number): Promise<MemoryWriteResult> {
  const state = await loadMemoryState(db, userId);
  if (!state.ok || state.value.needsMigration) return { ok: false, code: "failed" };

  const previous = version > 1 ? await readMemoryRevision(db, userId, version - 1) : { ok: true as const, value: { content: "", source: "settings" as const, createdAt: "" } };
  if (!previous.ok) return { ok: false, code: "failed" };
  if (!previous.value) return { ok: false, code: "missing_version" };
  const previousLines = parseStoredMemory(previous.value.content);
  const previousContent = formatMemoryDocument(previousLines);

  if (state.value.version !== version) {
    if (state.value.version === version + 1) {
      const latest = await readMemoryRevision(db, userId, state.value.version);
      if (latest.ok && latest.value?.source === "undo" && formatMemoryDocument(parseStoredMemory(latest.value.content)) === previousContent) {
        return { ok: true, version: state.value.version, changes: [], lines: state.value.lines };
      }
    }
    return { ok: false, code: "stale" };
  }

  const saved = await saveMemoryDocument(db, {
    expectedVersion: version,
    content: previousContent,
    changes: diffMemoryLines(state.value.lines, previousLines),
    source: "undo",
  });
  if (saved.ok) return { ok: true, version: saved.value.version, changes: [], lines: previousLines };
  if (saved.code === "conflict") return { ok: false, code: "stale" };
  return { ok: false, code: "failed" };
}

export type SettingsSaveResult =
  | { ok: true; state: MemoryState }
  | { ok: false; status: 400 | 409 | 500; error: string; code?: "conflict" };

/**
 * Ayarlar'da düz metin düzenleme (ve "Belleği temizle" = boş metin). Başlıklar sabit listeden; satır en çok 300,
 * belge en çok 6000 karakter (zaten uzunsa yalnız kısalabilir). Sır/kimlik bilgisi burada da yazılmaz.
 */
export async function saveMemoryText(
  db: ToolDb,
  userId: string,
  input: { text: string; expectedVersion: number; source?: "settings" | "restore"; now: Date },
): Promise<SettingsSaveResult> {
  const parsed = parseMemoryDocument(input.text);
  if (!parsed.ok) return { ok: false, status: 400, error: parsed.error };
  const secret = parsed.lines.find((line) => containsSecret(line.text));
  if (secret) {
    return { ok: false, status: 400, error: "Şifre, kart ya da kimlik numarası, API anahtarı gibi bilgileri belleğe kaydetmiyorum." };
  }

  const state = await ensureMemoryMigrated(db, userId, { now: input.now });
  if (!state.ok) return { ok: false, status: 500, error: "Bellek okunamadı." };

  const content = formatMemoryDocument(parsed.lines);
  if (content.length > MEMORY_HARD_LIMIT && content.length > state.value.content.length) {
    return { ok: false, status: 400, error: `Bellek en çok ${MEMORY_HARD_LIMIT} karakter olabilir; biraz kısalt.` };
  }

  const saved = await saveMemoryDocument(db, {
    expectedVersion: input.expectedVersion,
    content,
    changes: diffMemoryLines(state.value.lines, parsed.lines),
    source: input.source ?? "settings",
  });
  if (!saved.ok) {
    if (saved.code === "conflict") {
      return { ok: false, status: 409, code: "conflict", error: "Bellek bu arada değişti. Güncel hâlini yükleyip yeniden dene." };
    }
    if (saved.code === "invalid") return { ok: false, status: 400, error: "Bellek kaydedilemedi; metni kontrol et." };
    return { ok: false, status: 500, error: "Bellek kaydedilemedi." };
  }
  return {
    ok: true,
    state: { ...state.value, content, lines: parsed.lines, version: saved.value.version, needsMigration: false, legacy: [] },
  };
}

/** Geçmişten geri yükleme: seçilen sürümün içeriği yeni bir sürüm olarak yazılır (kaynak `restore`). */
export async function restoreMemoryVersion(
  db: ToolDb,
  userId: string,
  input: { version: number; expectedVersion: number; now: Date },
): Promise<SettingsSaveResult> {
  const revision = await readMemoryRevision(db, userId, input.version);
  if (!revision.ok) return { ok: false, status: 500, error: "Sürüm okunamadı." };
  if (!revision.value) return { ok: false, status: 400, error: "Bu sürüm artık geçmişte yok." };
  const lines = parseStoredMemory(revision.value.content);
  // Eski taşıma sürümü 6000'i aşabilir; geri yüklenen içerik yine yalnız kısalabilir kuralına tabidir (DB de denetler).
  return saveMemoryText(db, userId, {
    text: formatMemoryDocument(lines),
    expectedVersion: input.expectedVersion,
    source: "restore",
    now: input.now,
  });
}
