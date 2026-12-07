// Bellek testleri için bellek içi veritabanı ve sahte revizyon modeli. `supabase/migrations/20261118100000_add_user_memory_documents.sql`
// sözleşmesini taklit eder:
// - save_memory_document: sürüm denetimi (40001), eski kayıt taşınmadan yazma ya da ikinci taşıma (55000), kapalı
//   bellekte sohbet yazması (55000), uzunluk (6000; taşıma 16000; uzun belge yalnız kısalabilir) ve son 30 sürüm,
// - set_memory_enabled, claim_memory_revision (günde `revisionLimit`),
// - tablolar: user_memory_documents, user_memory_revisions, user_memories (salt okunur), ai_logs (insert kaydı).
// `ai_tool_calls` RPC'leri ve okumaları `createToolCallsDb`'ye gider (aynı istemcide).

import { createToolCallsDb } from "./ai-tools-fakes.mjs";

const clone = (value) => (value === undefined ? null : JSON.parse(JSON.stringify(value)));
const TOOL_RPCS = new Set(["ai_record_tool_call", "ai_claim_tool_call", "ai_finish_tool_call", "ai_link_tool_calls"]);

/**
 * @param {{ userId?: string, legacy?: {type: string, content: string, importance?: number}[], document?: object | null,
 *   revisionLimit?: number, failSave?: object | null, now?: Date }} options
 */
export function createMemoryDb({ userId = "user-1", legacy = [], document = null, revisionLimit = 30, now, failReads = false } = {}) {
  const tools = createToolCallsDb({ userId, ...(now ? { now } : {}) });
  const state = {
    document: document ? { content: "", version: 0, enabled: true, legacy_migrated_at: null, updated_at: "2026-11-18T08:00:00.000Z", ...document } : null,
    revisions: [],
    legacy: legacy.map((item, index) => ({ id: `legacy-${index}`, user_id: userId, deleted_at: null, importance: 3, updated_at: `2026-06-0${index % 9 + 1}`, ...item })),
    revisionCount: 0,
    revisionLimit,
    logs: [],
    calls: [],
    userMessages: new Set(["user-row-1", "u-1", "u-2"]),
  };
  let clock = 0;
  const stamp = () => new Date(Date.UTC(2026, 10, 18, 9, 0, 0) + (clock += 1000)).toISOString();

  function save(args) {
    const content = args.p_content;
    const source = args.p_source;
    if (!["chat", "explicit_command", "settings", "migration", "undo", "restore"].includes(source)) return { data: null, error: { code: "22023", message: "Invalid memory source" } };
    if (typeof content !== "string" || /[\u0000-\u0009\u000B-\u001F\u007F]/.test(content)) return { data: null, error: { code: "22023", message: "bad content" } };
    if (!Array.isArray(args.p_ops) || args.p_ops.length > 20) return { data: null, error: { code: "22023", message: "bad ops" } };
    const currentLength = state.document?.content.length ?? 0;
    if (content.length > 16000 || (source !== "migration" && content.length > 6000 && content.length > currentLength)) {
      return { data: null, error: { code: "22023", message: "Memory document is too long" } };
    }
    if (args.p_user_message_id && !state.userMessages.has(args.p_user_message_id)) {
      return { data: null, error: { code: "22023", message: "Invalid memory user message" } };
    }
    const doc = state.document ?? { content: "", version: 0, enabled: true, legacy_migrated_at: null, updated_at: null };
    if (doc.version !== args.p_expected_version) return { data: null, error: { code: "40001", message: "Memory document version conflict" } };
    if (!doc.legacy_migrated_at) {
      const hasLegacy = state.legacy.some((row) => row.deleted_at === null);
      if (source !== "migration" && hasLegacy) return { data: null, error: { code: "55000", message: "Legacy memories must be migrated first" } };
    } else if (source === "migration") {
      return { data: null, error: { code: "55000", message: "Legacy memories were already migrated" } };
    }
    if (!doc.enabled && (source === "chat" || source === "explicit_command")) return { data: null, error: { code: "55000", message: "Memory is disabled" } };
    const version = doc.version + 1;
    const updatedAt = stamp();
    state.document = { ...doc, content, version, legacy_migrated_at: doc.legacy_migrated_at ?? updatedAt, updated_at: updatedAt };
    state.revisions.push({ user_id: userId, version, content, ops: clone(args.p_ops), source, user_message_id: args.p_user_message_id ?? null, created_at: updatedAt });
    state.revisions = state.revisions.filter((revision) => revision.version > version - 30);
    return { data: { version, updated_at: updatedAt }, error: null };
  }

  function rpc(name, args = {}) {
    if (TOOL_RPCS.has(name)) return tools.db.rpc(name, args);
    state.calls.push({ name, args: clone(args) });
    switch (name) {
      case "save_memory_document":
        return save(args);
      case "set_memory_enabled": {
        const doc = state.document ?? { content: "", version: 0, enabled: true, legacy_migrated_at: null, updated_at: stamp() };
        state.document = { ...doc, enabled: args.p_enabled };
        return { data: args.p_enabled, error: null };
      }
      case "claim_memory_revision": {
        if (state.revisionCount >= state.revisionLimit) return { data: { allowed: false, count: state.revisionCount, limit: state.revisionLimit }, error: null };
        state.revisionCount += 1;
        return { data: { allowed: true, count: state.revisionCount, limit: state.revisionLimit }, error: null };
      }
      default:
        return { data: null, error: { code: "PGRST202", message: `unknown rpc ${name}` } };
    }
  }

  function memoryFrom(table) {
    const filters = [];
    let orderBy = [];
    let limit = null;
    let inserted = null;
    const rowsFor = () => {
      if (table === "user_memory_documents") return state.document ? [{ user_id: userId, ...state.document }] : [];
      if (table === "user_memory_revisions") return state.revisions;
      if (table === "user_memories") return state.legacy;
      return [];
    };
    const run = () => {
      let list = rowsFor().filter((row) => filters.every(([kind, column, value]) => (kind === "eq" ? row[column] === value : row[column] === value)));
      for (const [column, ascending] of [...orderBy].reverse()) {
        list = [...list].sort((a, b) => (a[column] < b[column] ? -1 : a[column] > b[column] ? 1 : 0) * (ascending ? 1 : -1));
      }
      if (limit !== null) list = list.slice(0, limit);
      return list.map(clone);
    };
    const respond = (data) =>
      Promise.resolve(failReads && !inserted ? { data: null, error: { code: "08006", message: "down" } } : { data, error: null });
    const builder = {
      select() {
        state.calls.push({ name: `select:${table}` });
        return builder;
      },
      insert(row) {
        inserted = row;
        if (table === "ai_logs") state.logs.push(clone(row));
        else state.calls.push({ name: `insert:${table}`, row: clone(row) });
        return builder;
      },
      update(row) {
        state.calls.push({ name: `update:${table}`, row: clone(row) });
        inserted = row;
        return builder;
      },
      eq(column, value) {
        filters.push(["eq", column, value]);
        return builder;
      },
      is(column, value) {
        filters.push(["is", column, value]);
        return builder;
      },
      order(column, { ascending }) {
        orderBy.push([column, ascending]);
        return builder;
      },
      limit(count) {
        limit = count;
        return builder;
      },
      maybeSingle() {
        return respond(inserted ? null : (run()[0] ?? null));
      },
      single() {
        return respond(inserted ? null : (run()[0] ?? null));
      },
      then(resolve, reject) {
        return respond(inserted ? null : run()).then(resolve, reject);
      },
    };
    return builder;
  }

  const db = {
    rpc: async (name, args) => rpc(name, args),
    from: (table) => (table === "ai_tool_calls" ? tools.db.from(table) : memoryFrom(table)),
  };

  return {
    db,
    state,
    tools,
    /** Belgenin anlık içeriği ("" boş). */
    content: () => state.document?.content ?? "",
    rpcCalls: (name) => state.calls.filter((call) => call.name === name),
  };
}

/**
 * Sahte revizyon/taşıma modeli: sıradaki cevabı (JSON nesne ya da `{ throws }` / `{ message }`) döner; istekler saklanır.
 * `create` imzası `client.beta.messages.create(params, options)` ile aynıdır.
 */
export function fakeMemoryModel(replies = []) {
  const requests = [];
  const queue = [...replies];
  const client = {
    beta: {
      messages: {
        async create(params) {
          requests.push(JSON.parse(JSON.stringify(params)));
          const next = queue.shift();
          if (next === undefined) throw new Error("fake model: no reply queued");
          if (next.throws) throw next.throws;
          if (next.message) return next.message;
          return {
            id: `msg_${requests.length}`,
            model: params.model,
            stop_reason: "end_turn",
            stop_details: null,
            content: [
              { type: "thinking", thinking: "" },
              { type: "text", text: JSON.stringify(next) },
            ],
            usage: { input_tokens: 900, output_tokens: 120 },
          };
        },
      },
    },
  };
  return { client, requests };
}

/** Revizyon cevabı kurucuları. */
export const op = {
  add: (section, text, evidence) => ({ op: "add", line: "", section, text, evidence, reason: "new_info" }),
  replace: (line, section, text, evidence, reason = "user_correction") => ({ op: "replace", line, section, text, evidence, reason }),
  delete: (line, section, reason = "user_forget") => ({ op: "delete", line, section, text: "", evidence: "", reason }),
};
