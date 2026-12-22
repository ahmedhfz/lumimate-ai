// Golden fixture'ını (tests/fixtures/nutrition-ai-outputs.json) güncel öğün/tabak istemleriyle GERÇEK modelden yeniden
// alır. Ücretlidir: yalnız --live ile çağrı yapar, --max-calls sınırını aşan seçimde hiç çağrı yapmadan durur ve her
// denemeyi (başarısız olsa da) bir çağrı sayar; yeniden deneme yoktur. Çağrı ayarları canlı route'unkiyle aynıdır
// (buildMealParseRequest / buildPlateParseRequest: model, effort, şema, fallback); bağlam boştur (gün kayıtları,
// kütüphane ve USER_PORTIONS yok), saat bugünün 13:00'ı (İstanbul).
//
// Kullanım (apps/web içinden):
//   node scripts/capture-nutrition-golden.mjs --meals 0,1,2 --out <yakalama.json>               # kuru: yalnız seçimi yazar
//   node scripts/capture-nutrition-golden.mjs --meals 0,1,2 --out <yakalama.json> --live --max-calls 3 [--env-file <.env.local>]
//   node scripts/capture-nutrition-golden.mjs --plates 0,1 --plate-dir <klasör> --out <yakalama.json> --live --max-calls 2
//   node scripts/capture-nutrition-golden.mjs --apply <yakalama.json>                          # fixture'a yazar
//
// --meals / --plates fixture dizilerindeki sıra numaralarıdır ("all" hepsi). Tabak fotoğrafları repoda yoktur:
// --plate-dir içinde vaka girdisinin ":" sonrasındaki adıyla (uzantısızsa .jpg/.jpeg/.png/.webp) aranır.
// Anahtar: ANTHROPIC_API_KEY ortamda yoksa --env-file dosyasından (varsayılan depo kökündeki .env.local) YALNIZ bu
// değişken okunur; değer hiçbir yere yazılmaz. Hata çıktısında yalnız hata türü, HTTP durumu ve istek kimliği görünür.
// --apply, yakalamadaki başarılı vakaların raw'ını fixture'a koyar ve bütün vakaların expected'ını bugünkü bağlama
// hattıyla yeniden hesaplar. Bütün vakalar güncel sürümdeyse sürüm/tarih yine üst düzeyde tek alan olur; kısmi yenilemede
// yenilenen vaka kendi prompt_version ve captured_at alanlarını taşır.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import Anthropic from "@anthropic-ai/sdk";

import { getIstanbulDayKey, getNutritionModel } from "../lib/ai/nutrition/common.ts";
import { groundMealParseResult } from "../lib/ai/nutrition/grounding.ts";
import { NUTRITION_MEAL_PROMPT_VERSION, buildMealParseRequest, validateMealParseOutput } from "../lib/ai/nutrition/meal-parser.ts";
import { NUTRITION_PLATE_PROMPT_VERSION, buildPlateParseRequest } from "../lib/ai/nutrition/plate-parser.ts";
import { getReferenceIndex } from "../lib/nutrition-reference/dataset.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_PATH = path.join(here, "../tests/fixtures/nutrition-ai-outputs.json");
const DEFAULT_ENV_FILE = path.join(here, "../../../.env.local");
const CURRENT_VERSIONS = { meal: NUTRITION_MEAL_PROMPT_VERSION, plate: NUTRITION_PLATE_PROMPT_VERSION };
const KIND_KEYS = { meal: "meals", plate: "plates" };
const IMAGE_TYPES = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };
// Route'un görsel sınırı (request-body.ts): daha büyük fotoğraf canlıda zaten reddedilir.
const MAX_IMAGE_BASE64 = 4_000_000;

const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));
const writeJson = (file, value) => writeFileSync(file, `${JSON.stringify(value, null, 1)}\n`);

function fail(message) {
  console.error(message);
  process.exit(1);
}

function parseIndexList(value, length, label) {
  if (!value) return [];
  if (value === "all") return Array.from({ length }, (_, index) => index);
  const indexes = value.split(",").map((part) => Number(part.trim()));
  for (const index of indexes) {
    if (!Number.isInteger(index) || index < 0 || index >= length) fail(`${label}: geçersiz sıra ${index} (0-${length - 1})`);
  }
  return [...new Set(indexes)];
}

/** Ortamda yoksa env dosyasından YALNIZ ANTHROPIC_API_KEY'i process.env'e koyar; başka değişken yüklenmez. */
function loadApiKey(envFile) {
  if (process.env.ANTHROPIC_API_KEY?.trim()) return true;
  if (!existsSync(envFile)) return false;
  for (const line of readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?ANTHROPIC_API_KEY\s*=\s*(.*)$/.exec(line);
    if (!match) continue;
    let value = match[1].trim();
    if (value.length >= 2 && (value[0] === '"' || value[0] === "'") && value.at(-1) === value[0]) value = value.slice(1, -1);
    if (value) process.env.ANTHROPIC_API_KEY = value;
  }
  return Boolean(process.env.ANTHROPIC_API_KEY?.trim());
}

/** Env dosyası ANTHROPIC_NUTRITION_MODEL seçiyor mu (bilgi amaçlı; bu betik onu yüklemez). */
function describeEnvFileModel(envFile) {
  if (!existsSync(envFile)) return "env dosyası yok";
  const line = readFileSync(envFile, "utf8")
    .split(/\r?\n/)
    .find((row) => /^\s*(?:export\s+)?ANTHROPIC_NUTRITION_MODEL\s*=/.test(row));
  const value = line?.split("=").slice(1).join("=").trim().replace(/^["']|["']$/g, "") ?? "";
  if (!value) return "tanımsız ya da boş";
  return /^[a-z0-9.-]{3,64}$/.test(value) ? value : "tanımlı (model adına benzemiyor)";
}

function describeError(error) {
  if (error instanceof Anthropic.APIConnectionError) return error.name;
  if (error instanceof Anthropic.APIError) {
    return `${error.name} status=${error.status ?? "?"} type=${error.type ?? "?"} request_id=${error.requestID ?? "?"}`;
  }
  return error instanceof Error ? error.name : "unknown_error";
}

function plateImage(input, plateDir) {
  if (!plateDir) fail("Tabak vakası için --plate-dir gerekli (fotoğraflar repoda yok).");
  const name = input.slice(input.indexOf(":") + 1);
  const candidates = path.extname(name) ? [name] : Object.keys(IMAGE_TYPES).map((extension) => `${name}${extension}`);
  const file = candidates.map((candidate) => path.join(plateDir, candidate)).find((candidate) => existsSync(candidate));
  if (!file) fail(`Fotoğraf bulunamadı: ${input}`);
  const mediaType = IMAGE_TYPES[path.extname(file).toLowerCase()];
  if (!mediaType) fail(`Desteklenmeyen görsel türü: ${file}`);
  const data = readFileSync(file).toString("base64");
  if (data.length > MAX_IMAGE_BASE64) fail(`Fotoğraf route sınırından büyük (${data.length} base64 karakter): ${file}`);
  return { media_type: mediaType, data };
}

function messageText(message) {
  return message.content
    .flatMap((block) => (block.type === "text" ? [block.text] : []))
    .join("")
    .trim();
}

async function capture(values) {
  const fixture = readJson(FIXTURE_PATH);
  const selection = [
    ...parseIndexList(values.meals, fixture.meals.length, "--meals").map((index) => ({ kind: "meal", index, input: fixture.meals[index].input })),
    ...parseIndexList(values.plates, fixture.plates.length, "--plates").map((index) => ({ kind: "plate", index, input: fixture.plates[index].input })),
  ];
  if (selection.length === 0) fail("Seçim boş: --meals ve/veya --plates verin.");
  if (!values.out) fail("--out gerekli.");

  const envFile = path.resolve(values["env-file"] ?? DEFAULT_ENV_FILE);
  const model = getNutritionModel();
  const dayKey = getIstanbulDayKey(new Date());
  // İstanbul sabit UTC+3: bütün vakalar aynı saatte (öğle) ayrıştırılır, eski yakalamayla aynı öğün kuralı.
  const now = new Date(`${dayKey}T13:00:00+03:00`);

  console.log(`model=${model} local_time=${dayKey} 13:00 seçim=${selection.length} vaka`);
  console.log(`env dosyasındaki ANTHROPIC_NUTRITION_MODEL: ${describeEnvFileModel(envFile)}`);
  for (const { kind, index, input } of selection) console.log(`  ${kind}[${index}] ${input}`);

  // İstekler (fotoğraflar dahil) çağrıdan önce kurulur: eksik fotoğraf kuru çalıştırmada ya da hiç çağrı yapılmadan yakalanır.
  const requests = selection.map(({ kind, input }) =>
    kind === "meal"
      ? buildMealParseRequest({ model, text: input, now })
      : buildPlateParseRequest({ model, image: plateImage(input, values["plate-dir"]), now }),
  );

  if (!values.live) {
    console.log("Kuru çalıştırma: çağrı yapılmadı (--live ile çalışır).");
    return;
  }

  const maxCalls = Number(values["max-calls"]);
  if (!Number.isInteger(maxCalls) || maxCalls < 1) fail("--live için --max-calls (pozitif tam sayı) gerekli.");
  if (selection.length > maxCalls) fail(`Seçim (${selection.length}) --max-calls (${maxCalls}) sınırını aşıyor; çağrı yapılmadı.`);
  if (!loadApiKey(envFile)) fail("ANTHROPIC_API_KEY bulunamadı (ortam ya da --env-file).");

  // Canlı client'la aynı istek; yalnız yeniden deneme kapalı (her deneme bütçeden sayılır) ve zaman aşımı geniş.
  const client = new Anthropic({ timeout: 180_000, maxRetries: 0, logLevel: "warn" });
  const result = {
    captured_at: dayKey,
    local_time: `${dayKey} 13:00 Europe/Istanbul`,
    model_requested: model,
    prompt_versions: CURRENT_VERSIONS,
    calls: [],
  };

  for (const [position, { kind, index, input }] of selection.entries()) {
    const params = requests[position];
    const startedAt = Date.now();
    const entry = { kind, index, input };
    result.calls.push(entry);

    try {
      const message = await client.beta.messages.create(params);
      Object.assign(entry, {
        model: message.model,
        message_id: message.id,
        stop_reason: message.stop_reason,
        latency_ms: Date.now() - startedAt,
        usage: message.usage,
      });

      if (["refusal", "max_tokens", "schema_enforcement_failed"].includes(message.stop_reason)) {
        entry.status = message.stop_reason;
      } else {
        try {
          const raw = JSON.parse(messageText(message));
          const validated = validateMealParseOutput(raw);
          Object.assign(entry, validated.ok ? { status: "ok" } : { status: "invalid_output", reason: validated.reason }, { raw });
        } catch {
          entry.status = "json_parse_failed";
        }
      }
    } catch (error) {
      entry.status = "error";
      entry.error = describeError(error);
      entry.latency_ms = Date.now() - startedAt;
    }

    // Her çağrıdan sonra yazılır: yarıda kesilse de ödenmiş sonuç kaybolmaz.
    writeJson(values.out, result);
    const usage = entry.usage ? ` in=${entry.usage.input_tokens} out=${entry.usage.output_tokens}` : "";
    console.log(`${kind}[${index}] ${entry.status}${entry.error ? ` ${entry.error}` : ""}${usage} ${entry.latency_ms} ms`);
    if (entry.status === "error" && /status=(401|403)/.test(entry.error)) fail("Yetki hatası: kalan çağrılar yapılmadı.");
  }

  console.log(`Çağrı sayısı: ${result.calls.length}. Yakalama: ${values.out}`);
}

function apply(captureFile) {
  const fixture = readJson(FIXTURE_PATH);
  const captured = readJson(captureFile);
  const index = getReferenceIndex();
  let applied = 0;

  for (const call of captured.calls) {
    if (call.status !== "ok") continue;
    const cases = fixture[KIND_KEYS[call.kind]];
    const target = cases.find((row) => row.input === call.input);
    if (!target) fail(`Fixture'da yok: ${call.kind} ${call.input}`);
    target.raw = call.raw;
    target.prompt_version = captured.prompt_versions[call.kind];
    target.captured_at = captured.captured_at;
    if (call.model !== fixture.model) target.model = call.model;
    applied += 1;
  }

  // Sürüm/tarih bütün vakalarda aynıysa yine üst düzeyde tek alan olarak tutulur (fixture'ın asıl biçimi).
  const all = [...fixture.meals.map((row) => ["meal", row]), ...fixture.plates.map((row) => ["plate", row])];
  const allCurrent = all.every(([kind, row]) => (row.prompt_version ?? fixture.prompt_versions[kind]) === CURRENT_VERSIONS[kind]);
  const dates = new Set(all.map(([, row]) => row.captured_at ?? fixture.captured_at));
  if (allCurrent && dates.size === 1 && all.every(([, row]) => !row.model)) {
    fixture.captured_at = [...dates][0];
    fixture.prompt_versions = { ...CURRENT_VERSIONS };
    for (const [, row] of all) {
      delete row.prompt_version;
      delete row.captured_at;
    }
  }

  // expected bugünkü doğrulayıcı + bağlama hattının sonucudur (testteki ground ile aynı).
  for (const [, row] of all) {
    const validated = validateMealParseOutput(row.raw);
    if (!validated.ok) fail(`Geçersiz raw: ${row.input} (${validated.reason})`);
    row.expected = groundMealParseResult(row.raw, index).items.map((item) => ({
      name: item.name,
      value_source: item.value_source,
      reference_id: item.reference?.id ?? null,
      kcal: item.kcal,
    }));
  }

  // Alan sırası korunur: input, raw, expected, sonra varsa yakalama bilgisi.
  for (const key of ["meals", "plates"]) {
    fixture[key] = fixture[key].map(({ input, raw, expected, ...rest }) => ({ input, raw, expected, ...rest }));
  }

  writeJson(FIXTURE_PATH, fixture);
  console.log(`${applied} vaka güncellendi; expected ${all.length} vakada yeniden hesaplandı.`);
}

const { values } = parseArgs({
  options: {
    meals: { type: "string" },
    plates: { type: "string" },
    "plate-dir": { type: "string" },
    out: { type: "string" },
    live: { type: "boolean", default: false },
    "max-calls": { type: "string" },
    "env-file": { type: "string" },
    apply: { type: "string" },
  },
});

if (values.apply) {
  apply(values.apply);
} else {
  await capture(values);
}
