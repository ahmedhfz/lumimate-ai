import type { SupabaseClient } from "@supabase/supabase-js";
import type { AIChatRouteType } from "@/lib/ai/ai-logger";
import type { UserMemoryType } from "@/lib/ai/memory-builder";

type HandleExplicitMemoryCommandParams = {
  supabase: SupabaseClient;
  userId: string;
  message: string;
};

export type UserMemoryManagementRow = {
  id: string;
  type: UserMemoryType;
  content: string;
  importance: number;
  source: string;
  updatedAt: string | null;
};

type CreateUserMemoryParams = {
  supabase: SupabaseClient;
  userId: string;
  content: string | null;
  type?: UserMemoryType;
  source?: "explicit_user" | "manual_seed";
};

type ExplicitMemoryCommandResult =
  | {
      handled: false;
    }
  | {
      handled: true;
      reply: string;
      status: "completed" | "clarification" | "rejected" | "failed";
      routeType: AIChatRouteType;
      memoryContent?: string;
    };

type MemoryCommand =
  | { kind: "none" }
  | { kind: "remember"; content: string | null }
  | { kind: "forget"; query: string | null };

type UserMemoryRow = {
  id: string;
  type: UserMemoryType;
  content: string;
  importance: number | null;
};

type ScoredMemory = UserMemoryRow & {
  score: number;
};

const MAX_MEMORY_CONTENT_LENGTH = 300;
export const MAX_ACTIVE_USER_MEMORIES = 50;
const MIN_FORGET_MATCH_SCORE = 0.5;
const MEMORY_TYPES = new Set<UserMemoryType>([
  "preference",
  "behavior_pattern",
  "long_term_goal",
  "communication_style",
  "constraint",
]);
const STOP_WORDS = new Set([
  "bunu",
  "şunu",
  "sunu",
  "beni",
  "benim",
  "ve",
  "ile",
  "için",
  "icin",
  "daha",
  "iyi",
  "oluyor",
  "olduğunu",
  "oldugunu",
  "sevdiğimi",
  "sevdigimi",
  "tercih",
  "ediyorum",
  "ettiğimi",
  "ettigimi",
]);

export async function handleExplicitMemoryCommand(
  params: HandleExplicitMemoryCommandParams,
): Promise<ExplicitMemoryCommandResult> {
  const command = detectExplicitMemoryCommand(params.message);

  if (command.kind === "none") {
    return { handled: false };
  }

  if (command.kind === "remember") {
    return rememberExplicitMemory(params, command.content);
  }

  return forgetExplicitMemory(params, command.query);
}

export function isExplicitMemoryCommand(message: string) {
  return detectExplicitMemoryCommand(message).kind !== "none";
}

export async function listUserMemories(
  supabase: SupabaseClient,
  userId: string,
): Promise<{ ok: true; memories: UserMemoryManagementRow[] } | { ok: false; error: string }> {
  try {
    const { data, error } = await supabase
      .from("user_memories")
      .select("id,type,content,importance,source,updated_at")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .order("importance", { ascending: false })
      .order("updated_at", { ascending: false })
      .limit(50);

    if (error) {
      return { ok: false, error: "Bellek kayıtları okunamadı." };
    }

    return {
      ok: true,
      memories: ((data ?? []) as (UserMemoryRow & { source?: string | null; updated_at?: string | null })[])
        .map((memory) => {
          const type = normalizeMemoryType(memory.type);
          const content = collapseWhitespace(memory.content);

          if (!memory.id || !type || !content) return null;

          return {
            id: memory.id,
            type,
            content,
            importance: normalizeImportance(memory.importance),
            source: memory.source ?? "explicit_user",
            updatedAt: memory.updated_at ?? null,
          };
        })
        .filter((memory): memory is UserMemoryManagementRow => Boolean(memory)),
    };
  } catch {
    return { ok: false, error: "Bellek kayıtları okunamadı." };
  }
}

export async function createUserMemory(
  params: CreateUserMemoryParams,
): Promise<{ ok: true; memory: UserMemoryManagementRow } | { ok: false; error: string }> {
  const content = sanitizeMemoryContent(params.content);

  if (!content) {
    return { ok: false, error: "Bellek notu boş olamaz." };
  }

  if (content.length > MAX_MEMORY_CONTENT_LENGTH) {
    return { ok: false, error: "Bellek notu 300 karakterden kısa olmalı." };
  }

  if (containsSensitiveMemoryContent(content)) {
    return {
      ok: false,
      error: "Gizli anahtar, şifre, token, kimlik, finans veya sağlık bilgisini belleğe kaydetmiyorum.",
    };
  }

  const type = params.type ?? classifyMemoryType(content);
  const importance = getMemoryImportance(type);
  const source = params.source ?? "manual_seed";

  try {
    const activeMemories = await fetchActiveMemories(params.supabase, params.userId);
    const duplicate = activeMemories.find(
      (memory) => memory.type === type && normalizeForComparison(memory.content) === normalizeForComparison(content),
    );

    if (duplicate) {
      const { data, error } = await params.supabase
        .from("user_memories")
        .update({
          importance: Math.max(normalizeImportance(duplicate.importance), importance),
          source,
        })
        .eq("id", duplicate.id)
        .eq("user_id", params.userId)
        .is("deleted_at", null)
        .select("id,type,content,importance,source,updated_at")
        .single();

      if (error) {
        return { ok: false, error: "Bellek kaydı güncellenemedi." };
      }

      return { ok: true, memory: mapManagementMemory(data) };
    }

    if (activeMemories.length >= MAX_ACTIVE_USER_MEMORIES) {
      return {
        ok: false,
        error: `Bellek sınırına ulaştın. Bellekte en fazla ${MAX_ACTIVE_USER_MEMORIES} bilgi saklanabilir; yenisini eklemek için önce eski bir kaydı sil.`,
      };
    }

    const { data, error } = await params.supabase
      .from("user_memories")
      .insert({
        user_id: params.userId,
        type,
        content,
        importance,
        source,
      })
      .select("id,type,content,importance,source,updated_at")
      .single();

    if (error) {
      return { ok: false, error: "Bilgi belleğe kaydedilemedi." };
    }

    return { ok: true, memory: mapManagementMemory(data) };
  } catch {
    return { ok: false, error: "Bilgi belleğe kaydedilemedi." };
  }
}

type UpdateUserMemoryParams = {
  supabase: SupabaseClient;
  userId: string;
  memoryId: string;
  /** Verilmezse içerik değişmez. */
  content?: string | null;
  /** Verilmezse tür değişmez. */
  type?: UserMemoryType;
};

export type UpdateUserMemoryResult =
  | { ok: true; memory: UserMemoryManagementRow }
  | { ok: false; error: string; status: 400 | 404 | 409 | 500 };

const MEMORY_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Kullanıcının kendi aktif memory kaydının içeriğini ve/veya türünü günceller (Ayarlar > AI ve Bellek). İçerik,
 * createUserMemory ile aynı kurallardan geçer: boş olamaz, 300 karakteri aşamaz, hassas bilgi (secret, şifre, kimlik,
 * finans, sağlık) saklanmaz. Tür değişirse önem türün varsayılanına çekilir. Aynı türde aynı içerikli başka aktif kayıt
 * varsa 409 döner (veritabanındaki tekil indeks de bunu korur). Satır sahipliği user_id filtresi ve RLS ile korunur.
 */
export async function updateUserMemory(params: UpdateUserMemoryParams): Promise<UpdateUserMemoryResult> {
  if (!params.memoryId || !MEMORY_ID_PATTERN.test(params.memoryId)) {
    return { ok: false, error: "Bellek kaydı seçilmedi.", status: 400 };
  }

  const contentProvided = params.content !== undefined;
  const content = contentProvided ? sanitizeMemoryContent(params.content ?? null) : null;

  if (!contentProvided && !params.type) {
    return { ok: false, error: "Güncellenecek bir alan yok.", status: 400 };
  }

  if (contentProvided) {
    if (!content) {
      return { ok: false, error: "Bellek notu boş olamaz.", status: 400 };
    }

    if (content.length > MAX_MEMORY_CONTENT_LENGTH) {
      return { ok: false, error: "Bellek notu 300 karakterden kısa olmalı.", status: 400 };
    }

    if (containsSensitiveMemoryContent(content)) {
      return {
        ok: false,
        error: "Gizli anahtar, şifre, token, kimlik, finans veya sağlık bilgisini belleğe kaydetmiyorum.",
        status: 400,
      };
    }
  }

  try {
    const activeMemories = await fetchActiveMemories(params.supabase, params.userId);
    const current = activeMemories.find((memory) => memory.id === params.memoryId);

    if (!current) {
      return { ok: false, error: "Bellek kaydı bulunamadı. Silinmiş olabilir.", status: 404 };
    }

    const nextContent = content ?? current.content;
    const nextType = params.type ?? current.type;
    const duplicate = activeMemories.find(
      (memory) =>
        memory.id !== current.id &&
        memory.type === nextType &&
        normalizeForComparison(memory.content) === normalizeForComparison(nextContent),
    );

    if (duplicate) {
      return { ok: false, error: "Bu bilgi zaten kayıtlı.", status: 409 };
    }

    const { data, error } = await params.supabase
      .from("user_memories")
      .update({
        content: nextContent,
        type: nextType,
        ...(nextType !== current.type ? { importance: getMemoryImportance(nextType) } : {}),
      })
      .eq("id", current.id)
      .eq("user_id", params.userId)
      .is("deleted_at", null)
      .select("id,type,content,importance,source,updated_at")
      .maybeSingle();

    if (error) {
      // 23505: user_memories_active_unique_idx (eşzamanlı bir kayıt aynı içeriği yazdı).
      if ((error as { code?: string }).code === "23505") {
        return { ok: false, error: "Bu bilgi zaten kayıtlı.", status: 409 };
      }

      return { ok: false, error: "Bellek kaydı güncellenemedi.", status: 500 };
    }

    if (!data) {
      return { ok: false, error: "Bellek kaydı bulunamadı. Silinmiş olabilir.", status: 404 };
    }

    return { ok: true, memory: mapManagementMemory(data) };
  } catch {
    return { ok: false, error: "Bellek kaydı güncellenemedi.", status: 500 };
  }
}

export async function softDeleteUserMemory(
  supabase: SupabaseClient,
  userId: string,
  memoryId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!memoryId) {
    return { ok: false, error: "Bellek kaydı seçilmedi." };
  }

  try {
    const { error } = await supabase
      .from("user_memories")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", memoryId)
      .eq("user_id", userId)
      .is("deleted_at", null);

    if (error) {
      return { ok: false, error: "Bellek kaydı silinemedi." };
    }

    return { ok: true };
  } catch {
    return { ok: false, error: "Bellek kaydı silinemedi." };
  }
}

function detectExplicitMemoryCommand(message: string): MemoryCommand {
  const cleanedMessage = collapseWhitespace(message);

  if (!cleanedMessage) {
    return { kind: "none" };
  }

  // v1 sadece açık komutları işler; implicit memory çıkarımı bilinçli olarak kapalıdır.
  const rememberMatch =
    cleanedMessage.match(/^(?:bunu|şunu|sunu)\s+hatırla\s*[:：-]\s*(.+)$/i) ??
    cleanedMessage.match(/^hatırla\s*[:：-]\s*(.+)$/i);

  if (rememberMatch) {
    return {
      kind: "remember",
      content: rememberMatch[1] ?? null,
    };
  }

  if (/^(?:bunu|şunu|sunu)?\s*hatırla\s*[:：-]?\s*$/i.test(cleanedMessage)) {
    return {
      kind: "remember",
      content: null,
    };
  }

  const forgetMatch = cleanedMessage.match(/^(.+?)\s+unut[.!?]*$/i);

  if (forgetMatch && !/\bunutma\b/i.test(cleanedMessage)) {
    const query = normalizeForgetQuery(forgetMatch[1] ?? "");

    return {
      kind: "forget",
      query,
    };
  }

  if (/^(?:bunu|şunu|sunu)?\s*unut[.!?]*$/i.test(cleanedMessage)) {
    return {
      kind: "forget",
      query: null,
    };
  }

  return { kind: "none" };
}

async function rememberExplicitMemory(
  params: HandleExplicitMemoryCommandParams,
  rawContent: string | null,
): Promise<ExplicitMemoryCommandResult> {
  const content = sanitizeMemoryContent(rawContent);

  if (!content) {
    return {
      handled: true,
      status: "clarification",
      routeType: "memory_ambiguous",
      reply: 'Ne hatırlamamı istediğini net yaz: "Bunu hatırla: kısa ve direkt cevap seviyorum."',
    };
  }

  if (content.length > MAX_MEMORY_CONTENT_LENGTH) {
    return {
      handled: true,
      status: "clarification",
      routeType: "memory_ambiguous",
      reply: "Bu bellek notu fazla uzun. 300 karakterden kısa ve kalıcı bir tercih olarak yaz.",
    };
  }

  if (containsSensitiveMemoryContent(content)) {
    return {
      handled: true,
      status: "rejected",
      routeType: "memory_rejected",
      reply: "Bunu bellekte saklamam doğru değil. Gizli anahtar, şifre, token, kimlik, finans veya sağlık bilgisini hatırlamam.",
    };
  }

  const type = classifyMemoryType(content);
  const importance = getMemoryImportance(type);

  try {
    // Duplicate aktif memory açılmaz; aynı tercih tekrar gelirse mevcut kayıt tazelenir.
    const activeMemories = await fetchActiveMemories(params.supabase, params.userId);
    const duplicate = activeMemories.find(
      (memory) => memory.type === type && normalizeForComparison(memory.content) === normalizeForComparison(content),
    );

    if (duplicate) {
      const { error } = await params.supabase
        .from("user_memories")
        .update({
          importance: Math.max(normalizeImportance(duplicate.importance), importance),
          source: "explicit_user",
        })
        .eq("id", duplicate.id)
        .eq("user_id", params.userId)
        .is("deleted_at", null);

      if (error) {
        return createMemoryFailureReply();
      }

      return {
        handled: true,
        status: "completed",
        routeType: "memory_remember",
        reply: "Bunu zaten hatırlıyorum; notu güncelledim.",
        memoryContent: content,
      };
    }

    if (activeMemories.length >= MAX_ACTIVE_USER_MEMORIES) {
      return {
        handled: true,
        status: "rejected",
        routeType: "memory_rejected",
        reply: `Bellek sınırına ulaştın. Bellekte en fazla ${MAX_ACTIVE_USER_MEMORIES} bilgi saklanabilir; yenisini eklemek için önce eski bir kaydı sil.`,
      };
    }

    const { error } = await params.supabase.from("user_memories").insert({
      user_id: params.userId,
      type,
      content,
      importance,
      source: "explicit_user",
    });

    if (error) {
      return createMemoryFailureReply();
    }

    return {
      handled: true,
      status: "completed",
      routeType: "memory_remember",
      reply: "Bunu hatırlayacağım.",
      memoryContent: content,
    };
  } catch {
    return createMemoryFailureReply();
  }
}

async function forgetExplicitMemory(
  params: HandleExplicitMemoryCommandParams,
  rawQuery: string | null,
): Promise<ExplicitMemoryCommandResult> {
  const query = sanitizeMemoryContent(rawQuery);

  if (!query) {
    return {
      handled: true,
      status: "clarification",
      routeType: "memory_ambiguous",
      reply: 'Hangi bilgiyi unutacağımı net yaz. Örnek: "Kısa cevap sevdiğimi unut."',
    };
  }

  try {
    const activeMemories = await fetchActiveMemories(params.supabase, params.userId);

    if (activeMemories.length === 0) {
      return {
        handled: true,
        status: "clarification",
        routeType: "memory_ambiguous",
        reply: "Bellekte unutabileceğim bir bilgi yok.",
      };
    }

    // Forget komutu hard delete yapmaz; kullanıcı geçmişini audit edebilmek için soft delete kullanılır.
    const matches = findMemoryMatches(activeMemories, query);

    if (matches.length === 0) {
      return {
        handled: true,
        status: "clarification",
        routeType: "memory_ambiguous",
        reply: "Bellekte buna uyan bir bilgi bulamadım. Daha net yazarsan silebilirim.",
      };
    }

    const [bestMatch, secondMatch] = matches;

    if (!bestMatch || (secondMatch && bestMatch.score === secondMatch.score)) {
      return {
        handled: true,
        status: "clarification",
        routeType: "memory_ambiguous",
        reply: "Bellekte birden fazla benzer bilgi buldum. Hangisini unutacağımı daha net yaz.",
      };
    }

    const { error } = await params.supabase
      .from("user_memories")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", bestMatch.id)
      .eq("user_id", params.userId)
      .is("deleted_at", null);

    if (error) {
      return createMemoryFailureReply();
    }

    return {
      handled: true,
      status: "completed",
      routeType: "memory_forget",
      reply: "Bunu unuttum.",
      memoryContent: bestMatch.content,
    };
  } catch {
    return createMemoryFailureReply();
  }
}

async function fetchActiveMemories(supabase: SupabaseClient, userId: string): Promise<UserMemoryRow[]> {
  const { data, error } = await supabase
    .from("user_memories")
    .select("id,type,content,importance")
    .eq("user_id", userId)
    .is("deleted_at", null)
    .limit(MAX_ACTIVE_USER_MEMORIES + 1);

  if (error) {
    throw error;
  }

  return ((data ?? []) as UserMemoryRow[])
    .map((memory) => ({
      id: memory.id,
      type: memory.type,
      content: collapseWhitespace(memory.content),
      importance: memory.importance,
    }))
    .filter((memory) => Boolean(memory.id && memory.type && memory.content));
}

function findMemoryMatches(memories: UserMemoryRow[], query: string): ScoredMemory[] {
  return memories
    .map((memory) => ({
      ...memory,
      score: scoreMemoryMatch(memory.content, query),
    }))
    .filter((memory) => memory.score >= MIN_FORGET_MATCH_SCORE)
    .sort((left, right) => right.score - left.score);
}

function scoreMemoryMatch(content: string, query: string) {
  const normalizedContent = normalizeForComparison(content);
  const normalizedQuery = normalizeForComparison(query);

  if (!normalizedContent || !normalizedQuery) return 0;
  if (normalizedContent === normalizedQuery) return 1;
  if (normalizedContent.includes(normalizedQuery) || normalizedQuery.includes(normalizedContent)) return 0.95;

  const contentTokens = new Set(tokenizeForMatch(normalizedContent));
  const queryTokens = tokenizeForMatch(normalizedQuery);

  if (contentTokens.size === 0 || queryTokens.length === 0) return 0;

  const sharedTokenCount = queryTokens.filter((token) => contentTokens.has(token)).length;

  if (sharedTokenCount < 2) return 0;

  return sharedTokenCount / Math.min(contentTokens.size, queryTokens.length);
}

function sanitizeMemoryContent(value: string | null) {
  const content = collapseWhitespace(value ?? "").replace(/^["'`]+|["'`]+$/g, "");
  return content;
}

// JS regex'inde kelime sınırı yalnız ASCII harflerini kelime karakteri sayar: "şifre", "ilaç", "üslup" gibi Türkçe
// harfle başlayan ya da biten kelimeler kaçar. Sınır bu yüzden Unicode harf/rakam ile kurulur. allowSuffix yalnız kelime başını arar;
// Türkçe ekli biçimler ("şifrem", "ilacımı", "kartım") de eşleşir.
function matchesWord(normalized: string, roots: readonly string[], { allowSuffix = false } = {}) {
  const start = "(?<![\\p{L}\\p{N}])";
  const end = allowSuffix ? "" : "(?![\\p{L}\\p{N}])";
  const pattern = new RegExp(`${start}(?:${roots.join("|")})${end}`, "u");
  // tr-TR küçük harf ASCII "I"yı noktasız yapar ("IBAN" → "ıban", "API KEY" → "apı key", "SIFRE" → "sıfre"); metin ı → i
  // katlanmış haliyle de denenir.
  return pattern.test(normalized) || pattern.test(normalized.replace(/ı/g, "i"));
}

// Kök listeleri normalizeForComparison çıktısıyla (tr-TR küçük harf, noktalama → tek boşluk) eşleşir; " ?" bitişik
// yazımı da kapsar ("api key" / "apikey").
const SENSITIVE_PREFIXES = [
  // Sırlar ve kimlik bilgileri.
  "api ?key",
  "token",
  "password",
  "passphrase",
  "secret",
  "private ?key",
  "service ?role",
  "bearer",
  "jwt",
  "access ?token",
  "refresh ?token",
  "şifre",
  "sifre",
  "parola",
  "tc ?kimlik",
  "kimlik ?numara",
  // Finans.
  "iban",
  "kredi ?kart",
  "banka",
  "maaş",
  "maas",
  // Sağlık. "sağlık" kökü burada değil: "sağlıklı beslenmek" bir hedef, hassas bilgi değil.
  "hastalık",
  "hastalik",
  "ilaç",
  "ilac",
  "depresyon",
  "tansiyon",
  "sağlığ",
  "saglig",
];
const SENSITIVE_WORDS = ["sağlık", "saglik"];

export function containsSensitiveMemoryContent(content: string) {
  const normalizedContent = normalizeForComparison(content);
  const compactContent = normalizedContent.replace(/\s+/g, "");

  // Guard konservatif kalır; belirsiz hassas içerik memory yerine reddedilir.
  return (
    matchesWord(normalizedContent, SENSITIVE_PREFIXES, { allowSuffix: true }) ||
    matchesWord(normalizedContent, SENSITIVE_WORDS) ||
    /\d{11,}/.test(compactContent)
  );
}

export function classifyMemoryType(content: string): UserMemoryType {
  const normalizedContent = normalizeForComparison(content);

  // Hafif rule-based sınıflandırma yeterli; LLM tabanlı extraction v1 kapsamı dışında. Tam kelime eşleşir
  // ("kullanma" kökü "kullanmak istiyorum"u kısıt saymasın).
  if (matchesWord(normalizedContent, ["cevap", "direkt", "kısa", "kisa", "uzun", "detay", "madde", "ton", "üslup", "uslup"])) {
    return "communication_style";
  }

  if (
    matchesWord(normalizedContent, [
      "istemiyorum",
      "sevmiyorum",
      "kaçın",
      "kacin",
      "olmasın",
      "olmasin",
      "kullanma",
      "tercih ?etmiyorum",
    ])
  ) {
    return "constraint";
  }

  if (matchesWord(normalizedContent, ["hedef", "amaç", "amac", "öğrenmek", "ogrenmek", "bitirmek", "kariyer", "uzun ?vadeli"])) {
    return "long_term_goal";
  }

  if (
    matchesWord(normalizedContent, ["yoğun", "yogun", "odaklan", "tek ?görev", "tek ?gorev", "rutin", "alışkanlık", "aliskanlik"])
  ) {
    return "behavior_pattern";
  }

  return "preference";
}

function getMemoryImportance(type: UserMemoryType) {
  if (type === "communication_style") return 5;
  if (type === "constraint" || type === "behavior_pattern" || type === "long_term_goal") return 4;
  return 3;
}

function normalizeForgetQuery(value: string) {
  const query = collapseWhitespace(value).replace(/^(?:bunu|şunu|sunu)\s+/i, "");
  const normalizedQuery = normalizeForComparison(query);

  if (!normalizedQuery || normalizedQuery === "bunu" || normalizedQuery === "şunu" || normalizedQuery === "sunu") {
    return null;
  }

  return query;
}

function normalizeImportance(importance: number | null) {
  if (typeof importance !== "number" || !Number.isFinite(importance)) return 3;
  return Math.min(5, Math.max(1, Math.round(importance)));
}

function normalizeMemoryType(type: string | null | undefined): UserMemoryType | null {
  if (!type) return null;
  return MEMORY_TYPES.has(type as UserMemoryType) ? (type as UserMemoryType) : null;
}

function mapManagementMemory(value: unknown): UserMemoryManagementRow {
  const memory = value as {
    id?: string;
    type?: string | null;
    content?: string | null;
    importance?: number | null;
    source?: string | null;
    updated_at?: string | null;
  };
  const type = normalizeMemoryType(memory.type) ?? "preference";

  return {
    id: memory.id ?? "",
    type,
    content: collapseWhitespace(memory.content ?? ""),
    importance: normalizeImportance(memory.importance ?? null),
    source: memory.source ?? "explicit_user",
    updatedAt: memory.updated_at ?? null,
  };
}

function tokenizeForMatch(value: string) {
  return Array.from(value.matchAll(/[\p{L}\p{N}]+/gu), (match) => match[0])
    .filter((token) => token.length >= 3)
    .filter((token) => !STOP_WORDS.has(token));
}

function normalizeForComparison(value: string) {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase("tr-TR")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function collapseWhitespace(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function createMemoryFailureReply(): ExplicitMemoryCommandResult {
  return {
    handled: true,
    status: "failed",
    routeType: "validation_error",
    reply: "Bellek işlemini şu an tamamlayamadım. Biraz sonra tekrar dene.",
  };
}
