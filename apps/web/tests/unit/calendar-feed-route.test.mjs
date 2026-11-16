import assert from "node:assert/strict";
import test from "node:test";
import { registerRouteHooks } from "./helpers/route-hooks.mjs";
import { readCalendar } from "./helpers/ics-check.mjs";

// Takvim adresi route'u (GET /api/v1/calendar/<belirteç>.ics) gerçek haliyle çalışır; Supabase istemcisi sahtedir
// (ağa ve veritabanına gidilmez). Doğrulananlar: belirteç biçimi (404, veritabanına gidilmeden), bilgi sızdırmayan aynı
// 404, hız sınırı (429 + Retry-After), beklenmeyen hata (502), başarılı cevabın başlıkları ve geçerli iCalendar gövdesi,
// belirtecin ve görev başlıklarının hiçbir loga düşmemesi. Veritabanı kuralları pgTAP'tedir
// (supabase/tests/calendar_feeds.test.sql).
registerRouteHooks({
  "@supabase/supabase-js": "export function createClient(...args) { return globalThis.__feedClient(...args); }",
});

const route = await import("../../app/api/v1/calendar/[feed]/route.ts");

const TOKEN = `lmc_${"Ab3_-x".repeat(7)}Q`;
const SECRET_TITLE = "gizli-görev-başlığı";
const ENV = { NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321", NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key" };

const logged = [];
for (const level of ["error", "warn", "log", "info", "debug"]) {
  console[level] = (...args) => {
    logged.push({ level, text: args.map((arg) => (typeof arg === "string" ? arg : JSON.stringify(arg) ?? String(arg))).join(" ") });
  };
}

function withEnv(values) {
  const previous = {};
  for (const key of Object.keys(ENV)) {
    previous[key] = process.env[key];
    if (values[key] === undefined) delete process.env[key];
    else process.env[key] = values[key];
  }
  return () => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
}

function feedClient(handler = () => ({ data: [], error: null })) {
  const calls = [];
  globalThis.__feedClient = (url, anonKey, options) => {
    calls.push({ kind: "create", url, anonKey, options });
    return {
      rpc: async (name, args) => {
        calls.push({ kind: "rpc", name, args });
        return handler(name, args);
      },
    };
  };
  return calls;
}

async function get(segment, { env = ENV } = {}) {
  const restore = withEnv(env);
  try {
    const request = new Request(`https://app.example.test/api/v1/calendar/${segment}`);
    return await route.GET(request, { params: Promise.resolve({ feed: segment }) });
  } finally {
    restore();
  }
}

const sampleRows = [
  {
    task_id: "9c000000-0000-4000-8000-000000000001",
    task_title: SECRET_TITLE,
    task_status: "todo",
    task_date: "2026-11-17",
    task_start: "2026-11-17T12:00:00+00:00",
    task_end: "2026-11-17T13:00:00+00:00",
    task_completed_at: null,
    task_created_at: "2026-11-10T08:00:00+00:00",
    task_updated_at: "2026-11-12T08:00:00+00:00",
  },
  {
    task_id: "9c000000-0000-4000-8000-000000000002",
    task_title: "Süt al",
    task_status: "done",
    task_date: "2026-11-16",
    task_start: null,
    task_end: null,
    task_completed_at: "2026-11-16T10:00:00+00:00",
    task_created_at: "2026-11-10T08:00:00+00:00",
    task_updated_at: "2026-11-16T10:00:00+00:00",
  },
];

function assertPrivateHeaders(response) {
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.match(response.headers.get("cache-control"), /private/);
  assert.equal(response.headers.get("x-robots-tag"), "noindex, nofollow, noarchive");
  assert.equal(response.headers.get("set-cookie"), null);
}

test("geçerli belirteç: 200, text/calendar, saklanmaz ve geçerli iCalendar döner", async () => {
  const calls = feedClient(() => ({ data: sampleRows, error: null }));
  const response = await get(`${TOKEN}.ics`);

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "text/calendar; charset=utf-8");
  assert.match(response.headers.get("content-disposition"), /^inline; filename="lumimate-gorevler\.ics"$/);
  assertPrivateHeaders(response);

  const { events, problems } = readCalendar(await response.text());
  assert.deepEqual(problems, []);
  assert.deepEqual(events.map((event) => event.props.SUMMARY).sort(), [SECRET_TITLE, "✓ Süt al"].sort());
  assert.ok(events.every((event) => event.props.URL.startsWith("https://app.example.test/dashboard/plan?date=")));

  assert.deepEqual(
    calls.filter((call) => call.kind === "rpc"),
    [{ kind: "rpc", name: "calendar_feed_events", args: { p_token: TOKEN } }],
    "veritabanına uzantısız belirteç gider",
  );
  const created = calls.find((call) => call.kind === "create");
  assert.equal(created.anonKey, "anon-key");
  assert.equal(created.options.auth.persistSession, false);
});

test("uzantısız adres de çalışır", async () => {
  const calls = feedClient();
  const response = await get(TOKEN);
  assert.equal(response.status, 200);
  assert.equal(calls.filter((call) => call.kind === "rpc")[0].args.p_token, TOKEN);
});

test("biçimi bozuk belirteç veritabanına gitmeden 404 alır", async () => {
  for (const segment of ["lmc_kisa.ics", `${TOKEN}.json`, `lm_${TOKEN.slice(4)}.ics`, `${TOKEN}x.ics`, "", "%00"]) {
    const calls = feedClient();
    const response = await get(segment);
    assert.equal(response.status, 404, segment);
    assert.equal(calls.length, 0, `${segment}: istemci oluşturulmadı`);
    assertPrivateHeaders(response);
  }
});

test("tanınmayan, yenilenmiş ya da kapatılmış adres aynı 404'ü alır (bilgi sızmaz)", async () => {
  feedClient();
  const malformed = await get("lmc_kisa.ics");
  feedClient(() => ({ data: null, error: { code: "42501", message: "Calendar feed token is not valid" } }));
  const unknown = await get(`${TOKEN}.ics`);

  assert.equal(unknown.status, 404);
  assert.equal(await unknown.text(), await malformed.text());
  assert.equal(unknown.headers.get("content-type"), malformed.headers.get("content-type"));
});

test("hız sınırı: 429 ve Retry-After (dakika 60 sn, gün İstanbul gece yarısına kalan)", async () => {
  feedClient(() => ({ data: null, error: { code: "54000", details: "minute" } }));
  const minute = await get(`${TOKEN}.ics`);
  assert.equal(minute.status, 429);
  assert.equal(minute.headers.get("retry-after"), "60");
  assertPrivateHeaders(minute);

  feedClient(() => ({ data: null, error: { code: "54000", details: "day" } }));
  const day = await get(`${TOKEN}.ics`);
  assert.equal(day.status, 429);
  const seconds = Number(day.headers.get("retry-after"));
  assert.ok(Number.isInteger(seconds) && seconds >= 1 && seconds <= 86_400, String(seconds));
});

test("beklenmeyen hata 502 döner; yalnız hata kodu ya da adı loglanır", async () => {
  feedClient(() => ({ data: null, error: { code: "XX000", message: `boom ${TOKEN}` } }));
  const failed = await get(`${TOKEN}.ics`);
  assert.equal(failed.status, 502);
  assert.ok(logged.some((entry) => entry.text === "[api/v1/calendar] rpc_failed XX000"));

  globalThis.__feedClient = () => ({
    rpc: async () => {
      throw new TypeError(`network ${TOKEN}`);
    },
  });
  const thrown = await get(`${TOKEN}.ics`);
  assert.equal(thrown.status, 502);
  assert.ok(logged.some((entry) => entry.text === "[api/v1/calendar] unexpected TypeError"));
});

test("Supabase yapılandırması yoksa 503", async () => {
  const calls = feedClient();
  const response = await get(`${TOKEN}.ics`, { env: {} });
  assert.equal(response.status, 503);
  assert.equal(calls.length, 0);
});

test("belirteç ve görev başlıkları hiçbir loga düşmez", () => {
  const all = logged.map((entry) => entry.text).join("\n");
  assert.equal(all.includes(TOKEN.slice(4)), false, "belirteç loglandı");
  assert.equal(all.includes(SECRET_TITLE), false, "görev başlığı loglandı");
});
