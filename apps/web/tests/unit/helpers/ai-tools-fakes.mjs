// Araç çağırma testleri için bellek içi `ai_tool_calls` sahtesi. `supabase/migrations/20261111160000_create_ai_tool_calls.sql`
// RPC sözleşmesini taklit eder (ai_record_tool_call, ai_claim_tool_call, ai_finish_tool_call, ai_link_tool_calls) ve
// tabloya `select` zinciri sunar:
// - kayıt sohbet + kullanıcı mesajı ister; aynı mesaj + parmak izi için etkin (failed/rejected/expired dışı) satır varsa
//   23505 döner; aynı anahtarın süresi geçmiş `pending` satırı önce `expired` yapılır,
// - sahiplenme süresi geçmiş kartı / kapanmış geri alma penceresini almaz (boş küme), DB saati `setDbNow` ile oynatılır;
//   kararda `decided_at`, geri alma başında (`→ undoing`) `undo_started_at` yazılır,
// - bitirme sütunları migration'daki gibi yazar (undo_failed'da undo korunur, undone/failed'da silinir).
// Değerler JSON'dan geçirilerek saklanır (veritabanı gibi: undefined alanlar düşer, nesneler kopyalanır).

const clone = (value) => (value === undefined ? null : JSON.parse(JSON.stringify(value)));

const FINISH_FROM = { applied: "running", failed: "running", undone: "undoing", undo_failed: "undoing" };
const INACTIVE = new Set(["failed", "rejected", "expired"]);

/**
 * @param {{ userId?: string, now?: Date, fail?: Record<string, object | ((args: object) => object | null)>, failReads?: boolean }} options
 * `fail[rpcName]` hata nesnesi (ya da args'tan hata üreten fonksiyon) verirse o RPC hata döner.
 */
export function createToolCallsDb({ userId = "user-1", now = new Date("2026-11-11T09:00:00.000Z"), fail = {}, failReads = false } = {}) {
  const rows = new Map();
  const calls = [];
  let sequence = 0;
  let dbNow = now.getTime();
  const stamp = () => new Date(dbNow + sequence).toISOString();
  const future = (iso) => iso !== null && Date.parse(iso) > dbNow;

  function rpc(name, args) {
    calls.push({ name, args: clone(args) });
    const injected = typeof fail[name] === "function" ? fail[name](args) : fail[name];
    if (injected) return { data: null, error: injected };

    switch (name) {
      case "ai_record_tool_call": {
        if (!args.p_thread_id || !args.p_user_message_id) return { data: null, error: { code: "P0002", message: "User message not found" } };
        if (args.p_status !== "pending" && args.p_status !== "running") return { data: null, error: { code: "22023", message: "bad status" } };
        if (args.p_status === "pending" && !future(args.p_expires_at)) return { data: null, error: { code: "22023", message: "bad expiry" } };

        for (const row of rows.values()) {
          if (row.user_message_id !== args.p_user_message_id || row.fingerprint !== args.p_fingerprint) continue;
          if (row.status === "pending" && !future(row.expires_at)) {
            row.status = "expired";
            row.args = null;
          }
          if (!INACTIVE.has(row.status)) return { data: null, error: { code: "23505", message: "duplicate key value" } };
        }

        sequence += 1;
        const id = `00000000-0000-4000-8000-${String(sequence).padStart(12, "0")}`;
        const row = {
          id,
          user_id: userId,
          thread_id: args.p_thread_id,
          user_message_id: args.p_user_message_id,
          assistant_message_id: null,
          provider_tool_use_id: args.p_provider_tool_use_id,
          tool_name: args.p_tool_name,
          tool_version: args.p_tool_version ?? 1,
          risk: args.p_risk,
          status: args.p_status,
          fingerprint: args.p_fingerprint,
          args: clone(args.p_args),
          preview: clone(args.p_preview ?? {}),
          result: null,
          undo: null,
          error_code: null,
          expires_at: args.p_status === "pending" ? args.p_expires_at : null,
          undo_expires_at: null,
          created_at: stamp(),
          decided_at: null,
          applied_at: null,
          undo_started_at: null,
          undone_at: null,
        };
        rows.set(id, row);
        return { data: clone(row), error: null };
      }
      case "ai_claim_tool_call": {
        const valid =
          (args.p_from === "pending" && (args.p_to === "running" || args.p_to === "rejected")) ||
          ((args.p_from === "applied" || args.p_from === "undo_failed") && args.p_to === "undoing");
        if (!valid) return { data: null, error: { code: "22023", message: "Invalid tool call transition" } };

        const row = rows.get(args.p_id);
        const claimable =
          row &&
          row.status === args.p_from &&
          (args.p_from === "pending" ? future(row.expires_at) : row.undo !== null && future(row.undo_expires_at));
        if (!claimable) return { data: [], error: null };

        row.status = args.p_to;
        if (args.p_from === "pending") row.decided_at = stamp();
        if (args.p_to === "undoing") row.undo_started_at = stamp();
        return { data: [clone(row)], error: null };
      }
      case "ai_finish_tool_call": {
        const row = rows.get(args.p_id);
        const from = FINISH_FROM[args.p_status];
        if (!from) return { data: null, error: { code: "22023", message: "Invalid tool call transition" } };
        if (!row) return { data: null, error: { code: "P0002", message: "Tool call not found" } };
        if (row.status !== from) return { data: null, error: { code: "22023", message: "Invalid tool call transition" } };
        if (args.p_status === "applied" && args.p_undo !== null && args.p_undo_expires_at === null) {
          return { data: null, error: { code: "22023", message: "Undo data needs an undo_expires_at" } };
        }

        const status = args.p_status;
        row.status = status;
        if (status === "applied" || status === "failed") row.result = clone(args.p_result);
        if (status === "undone" && args.p_result !== null) row.result = clone(args.p_result);
        if (status === "applied") row.undo = clone(args.p_undo);
        if (status === "failed" || status === "undone") row.undo = null;
        if (status === "applied") row.undo_expires_at = args.p_undo === null ? null : args.p_undo_expires_at;
        row.error_code = status === "failed" || status === "undo_failed" ? args.p_error_code : null;
        if (status === "applied") row.applied_at = stamp();
        if (status === "undone") row.undone_at = stamp();
        return { data: clone(row), error: null };
      }
      case "ai_link_tool_calls": {
        let count = 0;
        for (const row of rows.values()) {
          if (row.user_message_id === args.p_user_message_id && row.assistant_message_id === null) {
            row.assistant_message_id = args.p_assistant_message_id;
            count += 1;
          }
        }
        return { data: count, error: null };
      }
      default:
        return { data: null, error: { code: "PGRST202", message: `unknown rpc ${name}` } };
    }
  }

  function from(table) {
    const filters = [];
    let orderBy = null;
    let limit = null;
    const run = () => {
      if (table !== "ai_tool_calls") return [];
      let list = [...rows.values()].filter((row) => filters.every(([column, value]) => row[column] === value));
      if (orderBy) {
        const [column, ascending] = orderBy;
        list.sort((a, b) => (a[column] < b[column] ? -1 : a[column] > b[column] ? 1 : 0) * (ascending ? 1 : -1));
      }
      if (limit !== null) list = list.slice(0, limit);
      return list.map(clone);
    };
    const respond = (data) => Promise.resolve(failReads ? { data: null, error: { code: "08006", message: "down" } } : { data, error: null });
    const builder = {
      select() {
        calls.push({ name: `select:${table}` });
        return builder;
      },
      eq(column, value) {
        filters.push([column, value]);
        return builder;
      },
      order(column, { ascending }) {
        orderBy = [column, ascending];
        return builder;
      },
      limit(count) {
        limit = count;
        return builder;
      },
      maybeSingle() {
        return respond(run()[0] ?? null);
      },
      then(resolve, reject) {
        return respond(run()).then(resolve, reject);
      },
    };
    return builder;
  }

  return {
    db: { rpc: async (name, args) => rpc(name, args), from },
    rows,
    calls,
    rpcCalls: (name) => calls.filter((call) => call.name === name),
    /** DB saatini (`now()`) uygulama saatinden bağımsız oynatır (saat kayması testleri). */
    setDbNow: (date) => {
      dbNow = date.getTime();
    },
  };
}

export const UUID_IN_TEXT = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
