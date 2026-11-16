import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

// Lumi web araması: bayrak, kademeli sınırlar, günlük sayaç (fail-closed), araç tanımı, geçici kapatma, kaynak
// doğrulama ve toplama, validate-env kuralları. Ağ, veritabanı ve sağlayıcı yok (sahte RPC istemcisi).

const {
  WEB_SEARCH_LIMITS,
  WEB_SEARCH_SUSPEND_MS,
  buildWebSearchTool,
  isWebSearchEnabled,
  isWebSearchSuspended,
  parseWebSearchQuota,
  planWebSearchTurn,
  recordWebSearchUsage,
  resetWebSearchSuspension,
  suspendWebSearch,
  webSearchAllowance,
} = await import("../../lib/ai/web-search.ts");
const { MAX_UNCITED_WEB_SOURCES, MAX_WEB_SOURCES, parseWebSources, toWebSource } = await import("../../lib/ai/web-sources.ts");
const { carriesExternalContent, countWebSearches, createWebSourceCollector, isServerToolBlock, isWebSearchTool } = await import(
  "../../lib/ai/tools/server-tools.ts"
);

console.error = () => {};

const ON = { AI_WEB_SEARCH_ENABLED: "1" };

/** Sahte Supabase RPC istemcisi: çağrıları kaydeder, `handlers[name](args)` sonucunu döner. */
function rpcClient(handlers = {}) {
  const calls = [];
  return {
    calls,
    rpc: async (name, args) => {
      calls.push({ name, args });
      const handler = handlers[name];
      if (!handler) return { data: null, error: { code: "PGRST202", message: "function not found" } };
      return handler(args);
    },
  };
}

const usage = (tier, used) => ({ get_ai_web_search_usage: () => ({ data: { tier, used }, error: null }) });

test.beforeEach(() => resetWebSearchSuspension());

test("sınırlar tek yerde: allowlist/tester/admin 5/mesaj 40/gün, diğerleri 2/mesaj 3/gün", () => {
  assert.deepEqual(WEB_SEARCH_LIMITS, { privileged: { perMessage: 5, perDay: 40 }, standard: { perMessage: 2, perDay: 3 } });
  assert.deepEqual(webSearchAllowance({ tier: "standard", used: 0 }), { tier: "standard", used: 0, limit: 3, remaining: 3, maxUses: 2 });
  assert.equal(webSearchAllowance({ tier: "standard", used: 2 }).maxUses, 1);
  assert.equal(webSearchAllowance({ tier: "standard", used: 3 }).maxUses, 0);
  assert.equal(webSearchAllowance({ tier: "standard", used: 9 }).maxUses, 0, "aşılmış sayaç negatif olmaz");
  assert.equal(webSearchAllowance({ tier: "privileged", used: 0 }).maxUses, 5);
  assert.equal(webSearchAllowance({ tier: "privileged", used: 37 }).maxUses, 3);
  assert.equal(webSearchAllowance({ tier: "privileged", used: 40 }).maxUses, 0);
});

test("bayrak: yalnız tam '1' açar", () => {
  for (const value of [undefined, "", "0", "true", "yes", "2", "01"]) {
    assert.equal(isWebSearchEnabled({ AI_WEB_SEARCH_ENABLED: value }), false, String(value));
  }
  assert.equal(isWebSearchEnabled({ AI_WEB_SEARCH_ENABLED: "1" }), true);
  assert.equal(isWebSearchEnabled({ AI_WEB_SEARCH_ENABLED: " 1 " }), true);
  assert.equal(isWebSearchEnabled({}), false);
});

test("sayaç yükü katı doğrulanır (beklenmeyen biçim fail-closed)", () => {
  assert.deepEqual(parseWebSearchQuota({ tier: "standard", used: 1 }), { tier: "standard", used: 1 });
  assert.deepEqual(parseWebSearchQuota({ tier: "privileged", used: 0, extra: true }), { tier: "privileged", used: 0 });
  for (const value of [null, "x", {}, { tier: "admin", used: 0 }, { tier: "standard" }, { tier: "standard", used: -1 }, { tier: "standard", used: 1.5 }, { tier: "standard", used: "1" }]) {
    assert.equal(parseWebSearchQuota(value), null, JSON.stringify(value));
  }
});

test("araç tanımı: web_search_20250305, max_uses, yalnız ülke + saat dilimi (şehir yok)", () => {
  const tool = buildWebSearchTool(2);
  assert.deepEqual(tool, {
    type: "web_search_20250305",
    name: "web_search",
    max_uses: 2,
    user_location: { type: "approximate", country: "TR", timezone: "Europe/Istanbul" },
  });
  assert.equal("city" in tool.user_location, false);
  assert.equal("region" in tool.user_location, false);
  assert.equal("allowed_callers" in tool, false, "temel sürümde varsayılan direct");
  assert.equal(isWebSearchTool(tool), true);
  assert.equal(isWebSearchTool({ name: "list_tasks", input_schema: { type: "object" } }), false);
});

test("tur planı: bayrak kapalıyken RPC çağrılmaz; açıkken kademe ve kalan hakka göre araç", async () => {
  let client = rpcClient(usage("standard", 0));
  assert.deepEqual(await planWebSearchTurn(client, { env: {} }), { status: "off" });
  assert.deepEqual(client.calls, []);

  client = rpcClient(usage("standard", 0));
  let plan = await planWebSearchTurn(client, { env: ON });
  assert.equal(plan.status, "available");
  assert.equal(plan.tool.max_uses, 2);
  assert.deepEqual(client.calls, [{ name: "get_ai_web_search_usage", args: undefined }]);

  plan = await planWebSearchTurn(rpcClient(usage("standard", 2)), { env: ON });
  assert.equal(plan.tool.max_uses, 1, "max_uses = min(mesaj sınırı, günlük kalan)");

  plan = await planWebSearchTurn(rpcClient(usage("privileged", 10)), { env: ON });
  assert.equal(plan.tool.max_uses, 5);

  assert.deepEqual(await planWebSearchTurn(rpcClient(usage("standard", 3)), { env: ON }), { status: "unavailable", reason: "daily_limit" });
  assert.deepEqual(await planWebSearchTurn(rpcClient(usage("privileged", 40)), { env: ON }), { status: "unavailable", reason: "daily_limit" });
});

test("fail-closed: sayaç okunamazsa (RPC yok, RLS, ağ, bozuk yük, istisna) araç verilmez", async () => {
  const failures = [
    rpcClient(), // migration uygulanmamış: fonksiyon yok
    rpcClient({ get_ai_web_search_usage: () => ({ data: null, error: { code: "42501", message: "permission denied" } }) }),
    rpcClient({ get_ai_web_search_usage: () => ({ data: { tier: "standard" }, error: null }) }),
    rpcClient({ get_ai_web_search_usage: () => ({ data: null, error: null }) }),
    {
      rpc: async () => {
        throw new Error("fetch failed");
      },
    },
  ];
  for (const client of failures) {
    assert.deepEqual(await planWebSearchTurn(client, { env: ON }), { status: "unavailable", reason: "unavailable" });
  }
});

test("geçici kapatma: 400 sonrası süre boyunca RPC çağrılmadan araç verilmez, süre bitince döner", async () => {
  const now = 1_000_000;
  suspendWebSearch(now);
  assert.equal(isWebSearchSuspended(now + WEB_SEARCH_SUSPEND_MS - 1), true);
  assert.equal(isWebSearchSuspended(now + WEB_SEARCH_SUSPEND_MS), false);
  const client = rpcClient(usage("privileged", 0));
  assert.deepEqual(await planWebSearchTurn(client, { env: ON, now: now + 1 }), { status: "unavailable", reason: "unavailable" });
  assert.deepEqual(client.calls, []);
  assert.equal((await planWebSearchTurn(client, { env: ON, now: now + WEB_SEARCH_SUSPEND_MS })).status, "available");
});

test("sayaç yazımı: yalnız pozitif tam sayı gönderilir; hata fırlatmaz", async () => {
  const client = rpcClient({ record_ai_web_searches: () => ({ data: 3, error: null }) });
  assert.equal(await recordWebSearchUsage(client, 0), true);
  assert.equal(await recordWebSearchUsage(client, -2), true);
  assert.deepEqual(client.calls, []);
  assert.equal(await recordWebSearchUsage(client, 2), true);
  assert.deepEqual(client.calls, [{ name: "record_ai_web_searches", args: { p_count: 2 } }]);
  assert.equal(await recordWebSearchUsage(rpcClient(), 1), false);
  assert.equal(
    await recordWebSearchUsage(
      {
        rpc: async () => {
          throw new Error("down");
        },
      },
      1,
    ),
    false,
  );
});

test("kaynak doğrulama: yalnız http(s), kimlik bilgisiz; başlık tek satır ve kısa; alan adı www'süz", () => {
  assert.deepEqual(toWebSource("https://www.example.com/a?b=1#c", "  Başlık\n  ikinci\tsatır "), {
    url: "https://www.example.com/a?b=1#c",
    title: "Başlık ikinci satır",
    domain: "example.com",
  });
  for (const url of ["javascript:alert(1)", "data:text/html,x", "ftp://example.com/x", "//example.com", "https://user:pass@example.com/", "", null, 42, `https://e.com/${"a".repeat(2100)}`]) {
    assert.equal(toWebSource(url, "x"), null, String(url).slice(0, 40));
  }
  assert.equal(toWebSource("https://example.com", null).title, "example.com", "başlık yoksa alan adı");
  assert.equal(toWebSource("https://example.com", "a".repeat(300)).title.length, 120);
  // Yön değiştiren ve sıfır genişlikli karakterler atılır; uluslararası alan adı punycode kalır.
  assert.equal(toWebSource("https://example.com", `Kötü${String.fromCharCode(0x202e)}gizli${String.fromCharCode(0x200b)}`).title, "Kötü gizli");
  assert.equal(toWebSource("https://bücher.example/", "x").domain, "xn--bcher-kva.example");
});

test("saklanan kaynaklar yeniden doğrulanır: geçersiz atılır, tekilleşir, en fazla 8", () => {
  assert.equal(parseWebSources(undefined), undefined);
  assert.equal(parseWebSources("x"), undefined);
  assert.equal(parseWebSources([{ url: "javascript:alert(1)", title: "x" }]), undefined);
  const parsed = parseWebSources([
    { url: "https://a.example/1", title: "A" },
    { url: "https://a.example/1#ikinci", title: "A tekrar" },
    { url: "javascript:alert(1)", title: "kötü" },
    null,
    ...Array.from({ length: 12 }, (_, index) => ({ url: `https://b.example/${index}`, title: `B${index}` })),
  ]);
  assert.equal(parsed.length, MAX_WEB_SOURCES);
  assert.deepEqual(parsed.slice(0, 2).map((source) => source.title), ["A", "B0"]);
});

const result = (url, title) => ({ type: "web_search_result", url, title, encrypted_content: "enc", page_age: null });
const searchBlock = (urls) => ({ type: "web_search_tool_result", tool_use_id: "srvtoolu_1", content: urls.map((url) => result(url, `T ${url}`)) });
const citedText = (...urls) => ({
  type: "text",
  text: "x",
  citations: urls.map((url) => ({ type: "web_search_result_location", url, title: `Alıntı ${url}`, encrypted_index: "i", cited_text: "c" })),
});

test("kaynak toplama: önce alıntılar (sırayla, tekil); alıntı yoksa ilk 3 sonuç; http(s) dışı atılır", () => {
  const withCitations = createWebSourceCollector();
  withCitations.add([searchBlock(["https://r.example/1", "https://r.example/2"]), citedText("https://c.example/b", "https://c.example/a", "https://c.example/b")]);
  withCitations.add([citedText("javascript:alert(1)", "https://c.example/c")]);
  assert.deepEqual(withCitations.list().map((source) => source.url), ["https://c.example/b", "https://c.example/a", "https://c.example/c"]);

  const uncited = createWebSourceCollector();
  uncited.add([searchBlock(["https://r.example/1", "ftp://r.example/x", "https://r.example/2", "https://r.example/3", "https://r.example/4"])]);
  assert.equal(MAX_UNCITED_WEB_SOURCES, 3);
  assert.deepEqual(uncited.list().map((source) => source.url), ["https://r.example/1", "https://r.example/2", "https://r.example/3"]);

  const none = createWebSourceCollector();
  none.add([{ type: "text", text: "Selam", citations: null }, { type: "web_search_tool_result", tool_use_id: "s", content: { type: "web_search_tool_result_error", error_code: "unavailable" } }]);
  assert.deepEqual(none.list(), []);
});

test("sunucu bloğu yardımcıları: kirlilik, sayım ve blok tanıma", () => {
  assert.equal(carriesExternalContent([searchBlock(["https://r.example/1"])]), true);
  assert.equal(carriesExternalContent([searchBlock([])]), false);
  assert.equal(carriesExternalContent([{ type: "web_search_tool_result", tool_use_id: "s", content: { type: "web_search_tool_result_error", error_code: "too_many_requests" } }]), false);
  assert.equal(carriesExternalContent([{ type: "server_tool_use", id: "s", name: "web_search", input: {} }]), false);
  // Tanınmayan sunucu aracı sonucu muhafazakâr olarak harici sayılır.
  assert.equal(carriesExternalContent([{ type: "web_fetch_tool_result", tool_use_id: "s", content: {} }]), true);
  assert.equal(countWebSearches([searchBlock([]), searchBlock(["https://r.example/1"]), { type: "web_search_tool_result", content: { type: "web_search_tool_result_error" } }]), 2);
  assert.equal(isServerToolBlock({ type: "server_tool_use" }), true);
  assert.equal(isServerToolBlock({ type: "web_search_tool_result" }), true);
  assert.equal(isServerToolBlock({ type: "tool_result" }), false);
  assert.equal(isServerToolBlock({ type: "tool_use" }), false);
  assert.equal(isServerToolBlock({ type: "text" }), false);
});

const VALIDATE_ENV = fileURLToPath(new URL("../../../../scripts/validate-env.mjs", import.meta.url));

function runValidateEnv(extraEnv) {
  const env = { PATH: process.env.PATH ?? "", SystemRoot: process.env.SystemRoot ?? "", ...extraEnv };
  const run = spawnSync(process.execPath, [VALIDATE_ENV, "build"], { env, encoding: "utf8" });
  return { status: run.status, output: `${run.stdout}${run.stderr}` };
}

test("validate-env: AI_WEB_SEARCH_ENABLED opsiyonel, yalnız 0/1; public önekli bayrak reddedilir", () => {
  assert.equal(runValidateEnv({}).status, 0);
  assert.equal(runValidateEnv({ AI_WEB_SEARCH_ENABLED: "0" }).status, 0);
  assert.equal(runValidateEnv({ AI_WEB_SEARCH_ENABLED: "1" }).status, 0);
  for (const value of ["true", "yes", "2"]) {
    const run = runValidateEnv({ AI_WEB_SEARCH_ENABLED: value });
    assert.equal(run.status, 1, value);
    assert.match(run.output, /AI_WEB_SEARCH_ENABLED yalnız 0 ya da 1/);
  }
  for (const key of ["NEXT_PUBLIC_AI_WEB_SEARCH_ENABLED", "EXPO_PUBLIC_AI_WEB_SEARCH_ENABLED"]) {
    const run = runValidateEnv({ [key]: "1" });
    assert.equal(run.status, 1, key);
    assert.match(run.output, new RegExp(key));
  }
});
