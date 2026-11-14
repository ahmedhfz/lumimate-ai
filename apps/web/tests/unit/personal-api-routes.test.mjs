import assert from "node:assert/strict";
import test from "node:test";
import { registerRouteHooks } from "./helpers/route-hooks.mjs";

// Kişisel API route'ları (/api/v1/tasks, /api/v1/water) gerçek haliyle çalışır; Supabase istemcisi sahtedir (ağa ve
// veritabanına gidilmez). Doğrulananlar: anahtar biçimi (401, veritabanına gidilmeden), gövde ve istek kimliği
// denetimi, hızlı ekleme ayrıştırıcısıyla görev alanları, RPC hatalarının HTTP'ye çevrilmesi (401/429/400/409/502),
// kısa Türkçe mesaj ve anahtarın/gövdenin hiçbir loga düşmemesi. Veritabanı kuralları pgTAP'tedir
// (supabase/tests/personal_api_keys.test.sql).
registerRouteHooks({
  "@supabase/supabase-js": "export function createClient(...args) { return globalThis.__apiClient(...args); }",
});

const tasksRoute = await import("../../app/api/v1/tasks/route.ts");
const waterRoute = await import("../../app/api/v1/water/route.ts");
const { parseTaskCapture, parseWaterCapture } = await import("../../lib/personal-api/capture.ts");
const { readIdempotencyKey, readPersonalApiKey, secondsUntilIstanbulMidnight } = await import("../../lib/personal-api/request.ts");
const { dayLabel, taskMessage, waterMessage } = await import("../../lib/personal-api/messages.ts");
const { addDaysToDateKey, getIstanbulDateKey } = await import("@lumimate/shared");

const KEY = `lm_${"a".repeat(20)}B-_${"c".repeat(20)}`;
const SECRET_TEXT = "dişçi randevusu gizli-not";
const ENV = { NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321", NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key" };

// Bütün dosya boyunca konsol yakalanır: son test anahtarın ve gövdenin hiçbir loga düşmediğini doğrular.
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

/** Anon istemci sahtesi: handler(name, args) RPC cevabını döner; çağrılar kaydedilir. */
function apiClient(handler = () => ({ data: null, error: null })) {
  const calls = [];
  globalThis.__apiClient = (url, anonKey, options) => {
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

function post(path, { key = KEY, body, raw, headers = {} } = {}) {
  const allHeaders = { "content-type": "application/json", ...headers };
  if (key !== null) allHeaders.authorization = `Bearer ${key}`;
  return new Request(`https://app.example.test${path}`, {
    method: "POST",
    headers: allHeaders,
    body: raw ?? JSON.stringify(body),
  });
}

const taskRow = (args, overrides = {}) => ({
  data: [
    {
      task_id: "9a000000-0000-4000-8000-000000000001",
      task_title: args.p_title,
      task_date: args.p_due_date,
      task_start: args.p_start_time ?? null,
      task_end: args.p_end_time ?? null,
      replayed: false,
      ...overrides,
    },
  ],
  error: null,
});

const waterRow = (overrides = {}) => ({
  data: [
    {
      water_log_id: "9b000000-0000-4000-8000-000000000001",
      added_ml: 250,
      water_date: getIstanbulDateKey(),
      day_total_ml: 1250,
      target_ml: 2000,
      replayed: false,
      ...overrides,
    },
  ],
  error: null,
});

async function run(fn) {
  const restore = withEnv(ENV);
  try {
    return await fn();
  } finally {
    restore();
  }
}

// --- Saf kurallar ---------------------------------------------------------------------------------------------------

test("anahtar yalnız 'Bearer lm_…' biçiminde okunur", () => {
  assert.equal(readPersonalApiKey(`Bearer ${KEY}`), KEY);
  assert.equal(readPersonalApiKey(`bearer   ${KEY}  `), KEY);
  for (const header of [
    null,
    "",
    KEY,
    `Basic ${KEY}`,
    "Bearer",
    "Bearer lm_kisa",
    `Bearer ${KEY}x`,
    `Bearer xx_${KEY.slice(3)}`,
    `Bearer ${KEY} ekstra`,
    `Bearer ${KEY.slice(0, -1)}=`,
  ]) {
    assert.equal(readPersonalApiKey(header), null, String(header));
  }
});

test("istek kimliği isteğe bağlıdır; varsa biçimi denetlenir", () => {
  assert.deepEqual(readIdempotencyKey(null), { ok: true, value: null });
  assert.deepEqual(readIdempotencyKey(" tap-0001-aaaa "), { ok: true, value: "tap-0001-aaaa" });
  assert.equal(readIdempotencyKey("2f0c1b9e-7d1a-4b55-9c55-0e5c2b8b6f10").ok, true);
  for (const value of ["", "kisa", "boşluk var burada", "a".repeat(129), "x/y/z/w/v"]) {
    assert.equal(readIdempotencyKey(value).ok, false, value);
  }
});

test("görev metni hızlı ekleme ayrıştırıcısıyla çözülür", () => {
  const today = getIstanbulDateKey();
  const tomorrow = addDaysToDateKey(today, 1);

  assert.deepEqual(parseTaskCapture({ text: "yarın 15:00 dişçi" }, today), {
    ok: true,
    value: { title: "dişçi", dueDate: tomorrow, startTime: "15:00", endTime: "16:00" },
  });
  // Baştaki ifade çıkınca büyük harf korunur (formdaki gibi).
  assert.deepEqual(parseTaskCapture({ text: "Yarın 9'da dişçi" }, today).value, {
    title: "Dişçi",
    dueDate: tomorrow,
    startTime: "09:00",
    endTime: "10:00",
  });
  // Saat aralığı olduğu gibi; açık yıl ve gün.
  assert.deepEqual(parseTaskCapture({ text: "Doktor 20.11.2030 14:00-15:30" }, today).value, {
    title: "Doktor",
    dueDate: "2030-11-20",
    startTime: "14:00",
    endTime: "15:30",
  });
  // Tarih/saat yoksa bugün ve saatsiz; "akşam yemeği" görev adının parçasıdır.
  assert.deepEqual(parseTaskCapture({ text: "  akşam   yemeği hazırla " }, today).value, {
    title: "akşam yemeği hazırla",
    dueDate: today,
    startTime: null,
    endTime: null,
  });
  // Bağlantının içi tarih/saat sayılmaz.
  assert.deepEqual(parseTaskCapture({ text: "oku https://ornek.test/2026/11/05/haber?t=14:30" }, today).value, {
    title: "oku https://ornek.test/2026/11/05/haber?t=14:30",
    dueDate: today,
    startTime: null,
    endTime: null,
  });
  // Gün sonuna yakın tek saat: bitiş 23:59'da kalır.
  assert.deepEqual(parseTaskCapture({ text: "23:30 kitap" }, today).value, {
    title: "kitap",
    dueDate: today,
    startTime: "23:30",
    endTime: "23:59",
  });
});

test("geçersiz görev gövdeleri anlaşılır mesajla reddedilir", () => {
  const today = getIstanbulDateKey();
  const cases = [
    [null, /JSON nesnesi/],
    [[], /JSON nesnesi/],
    ["metin", /JSON nesnesi/],
    [{}, /"text" alanı metin/],
    [{ text: 5 }, /"text" alanı metin/],
    [{ text: "   " }, /boş olamaz/],
    [{ text: "a".repeat(201) }, /en çok 200/],
    [{ text: "yarın 15:00" }, /Görev adı boş kaldı/],
    [{ text: "süt al", date: "2026-11-14" }, /Bilinmeyen alan: "date"/],
    [{ text: "süt\u0000al" }, /kontrol karakteri/],
  ];
  for (const [body, message] of cases) {
    const result = parseTaskCapture(body, today);
    assert.equal(result.ok, false, JSON.stringify(body));
    assert.match(result.message, message);
  }
  assert.equal(parseTaskCapture({ text: "a".repeat(200) }, today).ok, true);
});

test("su gövdesi 1-2000 arası tam sayıdır", () => {
  assert.deepEqual(parseWaterCapture({ ml: 250 }), { ok: true, value: { amountMl: 250 } });
  assert.equal(parseWaterCapture({ ml: 1 }).ok, true);
  assert.equal(parseWaterCapture({ ml: 2000 }).ok, true);
  for (const body of [null, {}, { ml: "250" }, { ml: 0 }, { ml: 2001 }, { ml: 12.5 }, { ml: -5 }, { ml: 250, extra: 1 }]) {
    assert.equal(parseWaterCapture(body).ok, false, JSON.stringify(body));
  }
});

test("mesajlar kısa ve Türkçedir", () => {
  const today = "2026-11-13";
  assert.equal(dayLabel("2026-11-13", today), "Bugün");
  assert.equal(dayLabel("2026-11-14", today), "Yarın");
  assert.equal(dayLabel("2026-11-12", today), "Dün");
  assert.equal(dayLabel("2026-11-20", today), "20 Kasım Cuma");
  assert.equal(dayLabel("2027-01-05", today), "5 Ocak 2027");

  assert.equal(
    taskMessage({ title: "Dişçi", date: "2026-11-14", startTime: "15:00", endTime: "16:00", replayed: false }, today),
    "Görev eklendi: Dişçi · Yarın 15:00–16:00",
  );
  assert.equal(
    taskMessage({ title: "Süt al", date: today, startTime: null, endTime: null, replayed: true }, today),
    "Görev zaten eklenmişti: Süt al · Bugün",
  );
  const long = taskMessage({ title: "x".repeat(80), date: today, startTime: null, endTime: null, replayed: false }, today);
  assert.equal(long, `Görev eklendi: ${"x".repeat(59)}… · Bugün`);

  assert.equal(
    waterMessage({ addedMl: 250, date: today, dayTotalMl: 1250, targetMl: 2000, replayed: false }, today),
    "250 ml su eklendi · Bugün 1.250 / 2.000 ml",
  );
  assert.equal(
    waterMessage({ addedMl: 250, date: today, dayTotalMl: 1250, targetMl: null, replayed: true }, today),
    "Bu su kaydı zaten eklenmişti (250 ml) · Bugün 1.250 ml",
  );
});

test("günlük sınırın Retry-After'ı İstanbul gece yarısına kalan süredir", () => {
  // 20:59 UTC = 23:59 İstanbul.
  assert.equal(secondsUntilIstanbulMidnight(new Date("2026-11-13T20:59:00Z")), 60);
  assert.equal(secondsUntilIstanbulMidnight(new Date("2026-11-13T21:00:00Z")), 86400);
});

// --- Route'lar: kimlik ve gövde -------------------------------------------------------------------------------------

test("Supabase env yoksa 503 döner ve istemci açılmaz", async () => {
  const calls = apiClient();
  const restore = withEnv({});
  try {
    const response = await tasksRoute.POST(post("/api/v1/tasks", { body: { text: "süt al" } }));
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error, "not_configured");
    assert.equal(calls.length, 0);
  } finally {
    restore();
  }
});

test("anahtarsız ya da bozuk anahtarlı istek 401 alır ve veritabanına gidilmez", async () =>
  run(async () => {
    const calls = apiClient();
    const variants = [
      { key: null },
      { key: "lm_kisa" },
      { key: `${KEY}x` },
      { key: null, headers: { authorization: `Basic ${KEY}` } },
      { key: null, headers: { authorization: KEY } },
    ];
    for (const variant of variants) {
      for (const [route, path, body] of [
        [tasksRoute, "/api/v1/tasks", { text: "süt al" }],
        [waterRoute, "/api/v1/water", { ml: 250 }],
      ]) {
        const response = await route.POST(post(path, { ...variant, body }));
        assert.equal(response.status, 401, `${path} ${JSON.stringify(variant)}`);
        assert.equal(response.headers.get("www-authenticate"), 'Bearer realm="lumimate"');
        assert.equal(response.headers.get("cache-control"), "no-store");
        const json = await response.json();
        assert.equal(json.ok, false);
        assert.equal(json.error, "unauthorized");
        assert.equal(json.message, "Anahtar geçersiz ya da iptal edilmiş.");
      }
    }
    assert.equal(calls.length, 0);
  }));

test("geçersiz gövde, büyük gövde ve bozuk istek kimliği veritabanına gitmeden reddedilir", async () =>
  run(async () => {
    const calls = apiClient();
    const cases = [
      [tasksRoute, "/api/v1/tasks", { raw: "{bozuk" }, 400, /geçerli JSON değil/],
      [tasksRoute, "/api/v1/tasks", { raw: "" }, 400, /Gövde boş/],
      [tasksRoute, "/api/v1/tasks", { body: { text: "yarın 9'da" } }, 400, /Görev adı boş kaldı/],
      [tasksRoute, "/api/v1/tasks", { body: { title: "süt al" } }, 400, /Bilinmeyen alan: "title"/],
      [waterRoute, "/api/v1/water", { body: { ml: 0 } }, 400, /1 ile 2000/],
      [waterRoute, "/api/v1/water", { body: { ml: "250" } }, 400, /1 ile 2000/],
      [waterRoute, "/api/v1/water", { raw: JSON.stringify({ ml: 250, pad: "x".repeat(5000) }) }, 413, /çok büyük/],
      [waterRoute, "/api/v1/water", { body: { ml: 250 }, headers: { "idempotency-key": "kisa" } }, 400, /Idempotency-Key/],
    ];
    for (const [route, path, options, status, message] of cases) {
      const response = await route.POST(post(path, options));
      assert.equal(response.status, status, `${path} ${JSON.stringify(options).slice(0, 80)}`);
      const json = await response.json();
      assert.equal(json.ok, false);
      assert.match(json.message, message);
    }
    assert.equal(calls.length, 0);
  }));

// --- Route'lar: görev -----------------------------------------------------------------------------------------------

test("görev: metin ayrıştırılır, anon istemciyle tek RPC çağrılır ve 201 + kısa mesaj döner", async () =>
  run(async () => {
    const calls = apiClient((name, args) => taskRow(args));
    const tomorrow = addDaysToDateKey(getIstanbulDateKey(), 1);
    const response = await tasksRoute.POST(post("/api/v1/tasks", { body: { text: "yarın 15:00 dişçi" } }));

    assert.equal(response.status, 201);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), {
      ok: true,
      replayed: false,
      message: "Görev eklendi: dişçi · Yarın 15:00–16:00",
      task: { id: "9a000000-0000-4000-8000-000000000001", title: "dişçi", date: tomorrow, startTime: "15:00", endTime: "16:00" },
    });

    const [create, rpc, ...rest] = calls;
    assert.equal(rest.length, 0);
    assert.equal(create.kind, "create");
    assert.equal(create.url, ENV.NEXT_PUBLIC_SUPABASE_URL);
    assert.equal(create.anonKey, ENV.NEXT_PUBLIC_SUPABASE_ANON_KEY);
    assert.deepEqual(create.options.auth, { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false });
    assert.deepEqual(rpc, {
      kind: "rpc",
      name: "personal_api_create_task",
      args: {
        p_key: KEY,
        p_title: "dişçi",
        p_due_date: tomorrow,
        p_start_time: "15:00",
        p_end_time: "16:00",
        p_idempotency_key: null,
      },
    });
  }));

test("görev: saatsiz metin bugüne saatsiz yazılır; istek kimliği RPC'ye geçer; tekrar 200 döner", async () =>
  run(async () => {
    const today = getIstanbulDateKey();
    const calls = apiClient((name, args) => taskRow(args, { replayed: args.p_idempotency_key === "tap-0001-aaaa" }));

    const response = await tasksRoute.POST(
      post("/api/v1/tasks", { body: { text: "Süt al" }, headers: { "idempotency-key": "tap-0001-aaaa" } }),
    );
    assert.equal(response.status, 200);
    const json = await response.json();
    assert.equal(json.replayed, true);
    assert.equal(json.message, "Görev zaten eklenmişti: Süt al · Bugün");
    assert.deepEqual(calls[1].args, {
      p_key: KEY,
      p_title: "Süt al",
      p_due_date: today,
      p_start_time: null,
      p_end_time: null,
      p_idempotency_key: "tap-0001-aaaa",
    });
  }));

test("RPC hataları HTTP'ye çevrilir; ham mesaj dönmez", async () =>
  run(async () => {
    const cases = [
      [{ code: "42501", message: "Personal API key is not valid" }, 401, "unauthorized"],
      [{ code: "54000", details: "minute", message: "Personal API rate limit exceeded" }, 429, "rate_limited"],
      [{ code: "54000", details: "day", message: "Personal API rate limit exceeded" }, 429, "rate_limited"],
      [{ code: "22023", message: "Task title must be 1-200 characters" }, 400, "invalid_body"],
      [{ code: "23505", message: "Task id is already in use" }, 409, "conflict"],
      [{ code: "PGRST202", message: "Could not find the function" }, 502, "failed"],
      [{ code: "", message: "TypeError: fetch failed" }, 502, "failed"],
    ];
    for (const [error, status, code] of cases) {
      apiClient(() => ({ data: null, error }));
      const response = await tasksRoute.POST(post("/api/v1/tasks", { body: { text: SECRET_TEXT } }));
      assert.equal(response.status, status, error.code);
      const json = await response.json();
      assert.equal(json.error, code);
      assert.equal(JSON.stringify(json).includes(error.message), false, "ham veritabanı mesajı sızdı");
      if (status === 429) {
        const retryAfter = Number(response.headers.get("retry-after"));
        if (error.details === "minute") {
          assert.equal(retryAfter, 60);
          assert.equal(json.message, "Çok sık istek; bir dakika sonra tekrar dene.");
        } else {
          assert.ok(retryAfter >= 1 && retryAfter <= 86400);
          assert.equal(json.message, "Bugünlük istek sınırı doldu (200).");
        }
      }
    }
    assert.ok(logged.some((entry) => entry.text === "[api/v1/tasks] rpc_failed PGRST202"));
    assert.ok(logged.some((entry) => entry.text === "[api/v1/tasks] rpc_failed unknown"));
  }));

test("boş RPC sonucu ve fırlatan istemci 502 döner", async () =>
  run(async () => {
    apiClient(() => ({ data: [], error: null }));
    assert.equal((await tasksRoute.POST(post("/api/v1/tasks", { body: { text: "süt al" } }))).status, 502);

    globalThis.__apiClient = () => ({
      rpc: async () => {
        throw new TypeError(`network down ${KEY}`);
      },
    });
    const response = await waterRoute.POST(post("/api/v1/water", { body: { ml: 250 } }));
    assert.equal(response.status, 502);
    assert.equal((await response.json()).error, "failed");
    assert.ok(logged.some((entry) => entry.text === "[api/v1/water] unexpected TypeError"));
  }));

// --- Route'lar: su --------------------------------------------------------------------------------------------------

test("su: tek RPC, 201 ve günün toplamıyla mesaj", async () =>
  run(async () => {
    const calls = apiClient(() => waterRow());
    const response = await waterRoute.POST(
      post("/api/v1/water", { body: { ml: 250 }, headers: { "idempotency-key": "2f0c1b9e-7d1a-4b55-9c55-0e5c2b8b6f10" } }),
    );
    assert.equal(response.status, 201);
    assert.deepEqual(await response.json(), {
      ok: true,
      replayed: false,
      message: "250 ml su eklendi · Bugün 1.250 / 2.000 ml",
      water: {
        id: "9b000000-0000-4000-8000-000000000001",
        addedMl: 250,
        date: getIstanbulDateKey(),
        dayTotalMl: 1250,
        targetMl: 2000,
      },
    });
    assert.deepEqual(calls[1], {
      kind: "rpc",
      name: "personal_api_add_water",
      args: { p_key: KEY, p_amount_ml: 250, p_idempotency_key: "2f0c1b9e-7d1a-4b55-9c55-0e5c2b8b6f10" },
    });
  }));

test("su: hedef yoksa yalnız toplam; tekrar 200", async () =>
  run(async () => {
    apiClient(() => waterRow({ target_ml: null, replayed: true }));
    const response = await waterRoute.POST(post("/api/v1/water", { body: { ml: 250 } }));
    assert.equal(response.status, 200);
    assert.equal((await response.json()).message, "Bu su kaydı zaten eklenmişti (250 ml) · Bugün 1.250 ml");
  }));

test("su: hız sınırı 429 + Retry-After", async () =>
  run(async () => {
    apiClient(() => ({ data: null, error: { code: "54000", details: "minute" } }));
    const response = await waterRoute.POST(post("/api/v1/water", { body: { ml: 250 } }));
    assert.equal(response.status, 429);
    assert.equal(response.headers.get("retry-after"), "60");
  }));

// --- Gizlilik -------------------------------------------------------------------------------------------------------

test("anahtar, gövde ve görev metni hiçbir loga düşmez", () => {
  assert.ok(logged.length > 0, "testler log üretmeliydi (hata yolları)");
  for (const entry of logged) {
    assert.equal(entry.text.includes(KEY), false, `anahtar loglandı: ${entry.level}`);
    assert.equal(entry.text.includes(KEY.slice(3, 20)), false, `anahtarın parçası loglandı: ${entry.level}`);
    assert.equal(entry.text.includes(SECRET_TEXT), false, `görev metni loglandı: ${entry.level}`);
    assert.equal(entry.text.includes("dişçi"), false, `görev metni loglandı: ${entry.level}`);
  }
});
