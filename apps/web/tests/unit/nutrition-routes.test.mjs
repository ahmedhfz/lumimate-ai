import assert from "node:assert/strict";
import test from "node:test";
import { SUPABASE_SERVER_STUB, fakeSupabase, registerRouteHooks } from "./helpers/route-hooks.mjs";

// Beslenme route'ları gerçek haliyle çalışır; Supabase, Sentry, Anthropic istemcisi ve fetch sahtedir (ağa ve
// veritabanına gidilmez). Sıra ve yan etkiler doğrulanır: kota ne zaman tüketilir, AI ne zaman çağrılır, ne loglanır.
registerRouteHooks({
  "@/lib/supabase/server": SUPABASE_SERVER_STUB,
  "@sentry/nextjs": `export function withScope(fn) { fn({ setTag() {} }); }
    export function captureException(error) { (globalThis.__sentry ??= []).push(error.message); }`,
  "@/lib/ai/anthropic-client": `export * from "__real__";
    export function createClaudeClient() { return globalThis.__claude; }`,
});

const parseRoute = await import("../../app/api/nutrition/parse/route.ts");
const searchRoute = await import("../../app/api/nutrition/search/route.ts");
const barcodeRoute = await import("../../app/api/nutrition/barcode/route.ts");
const { default: Anthropic } = await import("@anthropic-ai/sdk");

const PNG_BASE64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const USER = { id: "user-1" };

function mealItem(overrides = {}) {
  return {
    meal: "breakfast",
    name: "Haşlanmış yumurta",
    quantity: 2,
    unit: "adet",
    grams: 100,
    kcal: 150,
    protein_g: 12,
    carbs_g: 1,
    fat_g: 10,
    confidence: 0.9,
    library_food_id: null,
    usda_query: "Egg, whole, cooked, hard-boiled",
    ...overrides,
  };
}

function claude(reply) {
  const requests = [];
  globalThis.__claude = {
    beta: {
      messages: {
        create: async (params) => {
          requests.push(params);
          if (reply instanceof Error) throw reply;
          return {
            id: "msg_1",
            model: "claude-opus-5-5",
            stop_reason: "end_turn",
            content: [{ type: "text", text: JSON.stringify(reply) }],
            usage: { input_tokens: 100, output_tokens: 20 },
            ...(reply?.__message ?? {}),
          };
        },
      },
    },
  };
  return requests;
}

const allowedUsage = () => ({ data: { allowed: true, role: "user", limit: 5, requestCount: 1 }, error: null });
const nutritionDay = () => ({ data: { entries: [{ meal: "breakfast", name: "Simit", kcal: 280 }] }, error: null });

function parseSupabase({ user = USER, usage = allowedUsage, day = nutritionDay, portions, foods } = {}) {
  return fakeSupabase({
    user,
    rpc: { consume_ai_daily_usage: usage, get_nutrition_day: day },
    tables: {
      foods: foods ?? (() => ({ data: [], error: null })),
      meal_entries:
        portions ??
        (() => ({
          data: [
            { name: "Pirinç pilavı", grams: 220, quantity: 1, unit: "porsiyon" },
            { name: "Pirinç pilavı", grams: 240, quantity: 240, unit: "g" },
          ],
          error: null,
        })),
      ai_logs: () => ({ data: null, error: null }),
    },
  });
}

/** Uygulamanın kendi kökeni: tarayıcı fetch'i POST'ta Origin gönderir. `{ Origin: undefined }` başlığı hiç göndermez. */
const ORIGIN = "http://localhost";

function post(body, headers = {}) {
  const allHeaders = Object.fromEntries(
    Object.entries({ "Content-Type": "application/json", Origin: ORIGIN, ...headers }).filter(([, value]) => value !== undefined),
  );
  return parseRoute.POST(
    new Request("http://localhost/api/nutrition/parse", {
      method: "POST",
      headers: allHeaders,
      body: JSON.stringify(body),
    }),
  );
}

const rpcNames = (calls) => calls.filter((call) => call.kind === "rpc").map((call) => call.name);
const logs = (calls) => calls.filter((call) => call.table === "ai_logs").map((call) => call.ops.find(([op]) => op === "insert")[1]);

test.beforeEach(() => {
  process.env.ANTHROPIC_API_KEY = "test-key";
  globalThis.__sentry = [];
});

test("parse: oturum yoksa 401, AI ve kota çağrılmaz", async () => {
  const calls = parseSupabase({ user: null });
  const requests = claude({ items: [], notes: null });
  const response = await post({ kind: "meal", text: "yumurta" });

  assert.equal(response.status, 401);
  assert.deepEqual(rpcNames(calls), []);
  assert.equal(requests.length, 0);
});

test("parse: köken doğrulanamazsa 403 (başka site, Origin yok, 'null'); log, bağlam, kota ve AI'a gidilmez", async () => {
  for (const origin of ["https://evil.example", "http://localhost:3000", undefined, "null"]) {
    for (const body of [
      { kind: "meal", text: "2 yumurta" },
      { kind: "plate", image: { media_type: "image/png", data: PNG_BASE64 } },
      { kind: "label", image: { media_type: "image/png", data: PNG_BASE64 } },
      { kind: "meal", text: "" },
    ]) {
      const calls = parseSupabase();
      const requests = claude({ items: [mealItem()], notes: null });
      const response = await post(body, { Origin: origin });
      const label = `${origin} ${body.kind}`;

      assert.equal(response.status, 403, label);
      assert.deepEqual(await response.json(), { error: "İstek kaynağı doğrulanamadı." }, label);
      assert.equal(response.headers.get("cache-control"), "no-store", label);
      // Oturum okunur (401 önce gelir); ai_logs, bağlam, porsiyon ve kota (consume_ai_daily_usage) dahil hiçbir yere gidilmez.
      assert.deepEqual(calls, [], label);
      assert.equal(requests.length, 0, label);
    }
  }

  parseSupabase({ user: null });
  assert.equal((await post({ kind: "meal", text: "yumurta" }, { Origin: "https://evil.example" })).status, 401);
});

test("parse: Vercel önizleme ya da yerel ağ adresinde Origin, Host başlığıyla eşleşince kabul edilir", async () => {
  // next start: request.url localhost görünür; tarayıcı siteye başka host'la girmiştir.
  parseSupabase();
  claude({ items: [mealItem()], notes: null });
  const response = await post(
    { kind: "meal", text: "2 yumurta" },
    { Origin: "https://lumimate-git-ozellik.vercel.app", "X-Forwarded-Host": "lumimate-git-ozellik.vercel.app" },
  );
  assert.equal(response.status, 200);
});

test("parse: büyük gövde JSON okunmadan 413 döner", async () => {
  parseSupabase();
  const response = await post({ kind: "meal", text: "yumurta" }, { "Content-Length": String(10 * 1024 * 1024) });
  assert.equal(response.status, 413);
});

test("parse: geçersiz istek 400 döner ve başarısız log yazılır; kota tüketilmez", async () => {
  const calls = parseSupabase();
  const response = await post({ kind: "meal", text: "" });

  assert.equal(response.status, 400);
  assert.deepEqual(rpcNames(calls), []);
  const [log] = logs(calls);
  assert.equal(log.success, false);
  assert.equal(log.route_type, "nutrition_parse");
});

test("parse: AI anahtarı yoksa ve bağlam okunamazsa kota tüketilmeden 500 döner", async () => {
  delete process.env.ANTHROPIC_API_KEY;
  let calls = parseSupabase();
  let response = await post({ kind: "meal", text: "yumurta" });
  assert.equal(response.status, 500);
  assert.equal(rpcNames(calls).includes("consume_ai_daily_usage"), false);
  assert.equal(logs(calls)[0].error_type, "missing_provider_config");

  process.env.ANTHROPIC_API_KEY = "test-key";
  calls = parseSupabase({ day: () => ({ data: null, error: { message: "boom" } }) });
  response = await post({ kind: "meal", text: "yumurta" });
  assert.equal(response.status, 500);
  assert.equal(rpcNames(calls).includes("consume_ai_daily_usage"), false);
  assert.equal(logs(calls)[0].error_type, "nutrition_context_read_failed");
});

test("parse: günlük limit dolduysa 429, AI çağrılmaz", async () => {
  const calls = parseSupabase({ usage: () => ({ data: { allowed: false, role: "user", limit: 5, requestCount: 5 }, error: null }) });
  const requests = claude({ items: [], notes: null });
  const response = await post({ kind: "meal", text: "yumurta" });

  assert.equal(response.status, 429);
  assert.equal(requests.length, 0);
  assert.equal(logs(calls)[0].error_type, "ai_daily_limit_reached");
});

test("parse: öğün metni bağlam ve kişisel porsiyonla ayrıştırılır, değerler referansa bağlanır", async () => {
  const calls = parseSupabase();
  const requests = claude({ items: [mealItem()], notes: null });
  const response = await post({ kind: "meal", text: "2 haşlanmış yumurta" });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.kind, "meal");
  assert.equal(body.items[0].value_source, "reference");
  assert.equal(body.items[0].reference.name, "Yumurta, haşlanmış");
  assert.equal(body.items[0].kcal, 155);

  const context = requests[0].messages[0].content[0].text;
  assert.match(context, /DAY_ENTRIES: \[\{"meal":"breakfast","name":"Simit","kcal":280\}\]/);
  assert.match(context, /\(bugün\)/);
  assert.match(context, /USER_PORTIONS: \[\{"name":"Pirinç pilavı","grams":230,"unit":null\}\]/);
  const portionQuery = calls.find((call) => call.table === "meal_entries");
  assert.deepEqual(portionQuery.ops.find(([op]) => op === "eq"), ["eq", "user_id", USER.id]);

  assert.deepEqual(rpcNames(calls), ["get_nutrition_day", "consume_ai_daily_usage"]);
  const [log] = logs(calls);
  assert.equal(log.success, true);
  assert.equal(log.prompt_version, "nutrition-meal-v3");
  assert.equal(log.input_tokens, 100);
});

test("parse: seçili geçmiş günün kayıtları okunur ve hedef gün bağlama girer; gün yoksa bugün", async () => {
  const istanbulDay = (offset) => {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
    const [year, month, day] = today.split("-").map(Number);
    return new Date(Date.UTC(year, month - 1, day + offset)).toISOString().slice(0, 10);
  };
  const dayArgs = (calls) => calls.filter((call) => call.name === "get_nutrition_day").map((call) => call.args);

  let calls = parseSupabase();
  let requests = claude({ items: [mealItem()], notes: null });
  let response = await post({ kind: "meal", text: "aynısından bir tane daha", day: istanbulDay(-1) });
  assert.equal(response.status, 200);
  assert.deepEqual(dayArgs(calls), [{ p_day: istanbulDay(-1) }]);
  assert.match(requests[0].messages[0].content[0].text, new RegExp(`^TARGET_DAY: ${istanbulDay(-1)} \\S+ \\(geçmiş gün\\)$`, "m"));

  // Gün gönderilmezse bugün; 30 günden eskisi sınıra oturur.
  calls = parseSupabase();
  claude({ items: [mealItem()], notes: null });
  await post({ kind: "meal", text: "yumurta" });
  assert.deepEqual(dayArgs(calls), [{ p_day: istanbulDay(0) }]);

  calls = parseSupabase();
  claude({ items: [mealItem()], notes: null });
  await post({ kind: "meal", text: "yumurta", day: istanbulDay(-90) });
  assert.deepEqual(dayArgs(calls), [{ p_day: istanbulDay(-30) }]);

  // Geçersiz gün kota ve AI'a gitmeden 400 döner.
  calls = parseSupabase();
  requests = claude({ items: [], notes: null });
  response = await post({ kind: "meal", text: "yumurta", day: "dün" });
  assert.equal(response.status, 400);
  assert.deepEqual(rpcNames(calls), []);
  assert.equal(requests.length, 0);
  assert.equal(logs(calls)[0].error_type, "invalid_meal_day");
});

test("parse: porsiyon geçmişi okunamazsa ayrıştırma boş listeyle sürer", async () => {
  parseSupabase({ portions: () => ({ data: null, error: { message: "boom" } }) });
  const requests = claude({ items: [mealItem()], notes: null });
  const response = await post({ kind: "meal", text: "yumurta" });

  assert.equal(response.status, 200);
  assert.match(requests[0].messages[0].content[0].text, /USER_PORTIONS: \[\]/);
});

test("parse: tabak fotoğrafı bağlanır ve porsiyon alır; etiket bağlanmaz ve porsiyon okumaz", async () => {
  let calls = parseSupabase();
  let requests = claude({ items: [mealItem({ meal: "lunch" })], notes: null });
  let response = await post({ kind: "plate", image: { media_type: "image/png", data: PNG_BASE64 } });
  let body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.kind, "plate");
  assert.equal(body.items[0].value_source, "reference");
  assert.match(requests[0].messages[0].content[1].text, /USER_PORTIONS/);
  assert.equal(logs(calls)[0].route_type, "nutrition_parse");
  assert.equal(logs(calls)[0].prompt_version, "nutrition-plate-v2");

  calls = parseSupabase();
  const label = {
    product_name: "Yulaf bar",
    serving_grams: 40,
    per_100_unit: "g",
    per_100: { kcal: 412, protein_g: 9.5, carbs_g: 58.3, fat_g: 14.8 },
    per_serving: { kcal: 165, protein_g: 3.8, carbs_g: 23.3, fat_g: 5.9 },
    notes: null,
  };
  requests = claude(label);
  response = await post({ kind: "label", image: { media_type: "image/png", data: PNG_BASE64 } });
  body = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(body, { kind: "label", label });
  assert.equal(calls.some((call) => call.table === "meal_entries"), false);
  assert.equal(logs(calls)[0].route_type, "nutrition_label");
});

test("parse: sağlayıcı reddi 422, bağlantı hatası 502 ve Sentry sinyali", async () => {
  parseSupabase();
  claude({ __message: { stop_reason: "refusal", stop_details: { category: "cyber" }, content: [] } });
  let response = await post({ kind: "meal", text: "yumurta" });
  assert.equal(response.status, 422);

  const calls = parseSupabase();
  claude(new Anthropic.APIConnectionError({ message: "down" }));
  response = await post({ kind: "meal", text: "yumurta" });
  assert.equal(response.status, 502);
  assert.equal(logs(calls)[0].error_type, "provider_fetch_failed");
  assert.ok(globalThis.__sentry.includes("provider_fetch_failed"));
});

// --- Barkod ---------------------------------------------------------------------------------------------------

function barcodeSupabase(row = null) {
  return fakeSupabase({ user: USER, tables: { foods: () => ({ data: row, error: null }) } });
}

function stubFetch(handler) {
  const urls = [];
  globalThis.fetch = async (url, init) => {
    urls.push(String(url));
    return handler(url, init);
  };
  return urls;
}

const getBarcode = (code) => barcodeRoute.GET(new Request(`http://localhost/api/nutrition/barcode?code=${code}`));
const offProduct = {
  product_name: "Ayran",
  quantity: "300 ml",
  nutrition_data_per: "100ml",
  nutriments: { "energy-kcal_100g": 35, proteins_100g: 1.7, carbohydrates_100g: 2.6, fat_100g: 1.8 },
};

test("barcode: geçersiz kod 400, oturum yoksa 401", async () => {
  barcodeSupabase();
  assert.equal((await getBarcode("12ab")).status, 400);
  fakeSupabase({ user: null });
  assert.equal((await getBarcode("8690000000001")).status, 401);
});

test("barcode: kütüphanedeki ürün Open Food Facts'e gitmeden ve birimiyle gelir", async () => {
  barcodeSupabase({ id: "food-1", name: "Ev ayranı", serving_description: "100 ml", serving_grams: 100, kcal: 38, protein_g: 1.8, carbs_g: 2.7, fat_g: 2 });
  const urls = stubFetch(() => {
    throw new Error("fetch beklenmiyordu");
  });
  const body = await (await getBarcode("8690000000001")).json();

  assert.equal(urls.length, 0);
  assert.equal(body.status, "found");
  assert.equal(body.product.libraryFoodId, "food-1");
  assert.equal(body.product.unit, "ml");
  assert.equal(body.product.per100.kcal, 38);
});

test("barcode: Open Food Facts bulunamadı, eksik, yoğun ve zaman aşımı durumları", async () => {
  barcodeSupabase();
  stubFetch(() => new Response("{}", { status: 404 }));
  assert.deepEqual(await (await getBarcode("8690000000001")).json(), { status: "not_found" });

  stubFetch(() => Response.json({ status: 1, product: { product_name: "X", nutriments: {} } }));
  assert.deepEqual(await (await getBarcode("8690000000001")).json(), { status: "incomplete", name: "X" }, "ad etikete ön dolu geçer");

  stubFetch(() => new Response("", { status: 429 }));
  assert.equal((await getBarcode("8690000000001")).status, 503);

  stubFetch(() => {
    throw new DOMException("timeout", "TimeoutError");
  });
  assert.equal((await getBarcode("8690000000001")).status, 502);
});

test("barcode: porsiyonla hatırlanan ürün ikinci okutmada aynı miktarla gelir", async () => {
  barcodeSupabase({ id: "food-3", name: "Kola", serving_description: "330 ml", serving_grams: 330, kcal: 139, protein_g: 0, carbs_g: 35, fat_g: 0 });
  stubFetch(() => {
    throw new Error("fetch beklenmiyordu");
  });
  const body = await (await getBarcode("5449000000996")).json();
  assert.deepEqual([body.product.unit, body.product.servingAmount, body.product.per100.kcal], ["ml", 330, 42]);
});

test("barcode: porsiyonsuz kütüphane kalemi Open Food Facts değeriyle gelir ama ona bağlanır (ezilmesin)", async () => {
  barcodeSupabase({ id: "food-2", name: "Ayran", serving_description: null, serving_grams: null, kcal: 70, protein_g: 3, carbs_g: 5, fat_g: 3 });
  const urls = stubFetch(() => Response.json({ status: 1, product: offProduct }));
  const body = await (await getBarcode("8690000000001")).json();

  assert.equal(urls.length, 1);
  assert.match(urls[0], /world\.openfoodfacts\.org\/api\/v2\/product\/8690000000001\.json/);
  assert.equal(body.product.libraryFoodId, "food-2");
  assert.equal(body.product.unit, "ml");
  assert.equal(body.product.packageAmount, 300);
});

// --- Arama ----------------------------------------------------------------------------------------------------

test("search: geçersiz sorgu 400, oturum yoksa 401", async () => {
  fakeSupabase({ user: USER });
  assert.equal((await searchRoute.GET(new Request("http://localhost/api/nutrition/search?q="))).status, 400);
  fakeSupabase({ user: null });
  assert.equal((await searchRoute.GET(new Request("http://localhost/api/nutrition/search?q=pilav"))).status, 401);
});

test("search: önce oturum sahibinin kütüphanesi, sonra Türkçe referans", async () => {
  const calls = fakeSupabase({
    user: USER,
    tables: {
      foods: () => ({
        data: [{ id: "food-1", name: "Annemin pilavı", aliases: ["pilav"], serving_description: "1 tabak", serving_grams: 200, kcal: 300, protein_g: 5, carbs_g: 55, fat_g: 7 }],
        error: null,
      }),
    },
  });
  const body = await (await searchRoute.GET(new Request("http://localhost/api/nutrition/search?q=pilav"))).json();

  assert.equal(body.library[0].name, "Annemin pilavı");
  assert.ok(body.reference.length > 0);
  assert.ok(body.reference.every((hit) => hit.name), "referans sonuçları Türkçe adlı");
  assert.deepEqual(calls.find((call) => call.table === "foods").ops.find(([op]) => op === "eq"), ["eq", "user_id", USER.id]);
});
