// Ajan test hesabındaki örnek veriyi kaldırır: `npm run test-account:reset [-- --dry-run]`.
//
// Yalnız seed kayıtlarına dokunur (seed-data.ts'teki tanıma kuralları: deterministik kimlik, sabit ad/işaret ya da
// tarihe bağlı değer); ajanın testlerde kendi yazdığı kayıtlar kalır. Yalnız uygulamanın RPC'leri: görevler uygulamadaki
// "Sil" gibi arşivlenir (satır silinmez, ekranda görünmez), tekrar kuralları durdurulur, beslenme kayıtları silinir,
// bellek belgesi seed metniyse boşaltılır. Geri alınmayanlar (RPC'si yok ya da durum): beslenme profili, onboarding,
// görev etiketleri ve onboarding'in yazdığı ürün olayı.
//
// Çıkış kodu: seed.ts ile aynı.

import { parseArgs } from "node:util";
import { EXIT_CODES, LiveSessionError } from "../session-store.ts";
import { openTestAccountClient, type TestAccountClient } from "./client.ts";
import {
  isSeedWaterLog,
  isSeedWeather,
  isSeedWeightLog,
  SEED_MEAL_RAW_INPUT,
  SEED_MEMORY,
  SEED_RECIPE,
  SEED_RECURRING,
  SEED_SAVED_MEAL,
  SEED_TASKS,
  seedId,
} from "./seed-data.ts";

const { values } = parseArgs({ options: { "dry-run": { type: "boolean", default: false } } });
const dryRun = values["dry-run"];

type PgError = { code?: string; message?: string } | null;

function must<T>(result: { data: T; error: PgError }, label: string): T {
  if (result.error) throw new Error(`${label}: ${result.error.message ?? "hata"} (${result.error.code ?? "?"})`);
  return result.data;
}

function rowsOf<T>(result: { data: T[] | null; error: PgError }, label: string): T[] {
  return must(result, label) ?? [];
}

/** Kaldırma çağrısı; `--dry-run`'da çağrılmaz, yalnız sayılır. */
async function apply(count: number, run: () => Promise<void>) {
  if (!dryRun) await run();
  return count;
}

const verb = () => (dryRun ? "kaldırılacak" : "kaldırıldı");

async function resetTasks(client: TestAccountClient, userId: string) {
  const ids = SEED_TASKS.map((task) => seedId(userId, "task", task.key));
  const rows = rowsOf(await client.from("tasks").select("id,status").in("id", ids).neq("status", "archived"), "görev okuma");
  for (const row of rows) {
    await apply(1, async () => {
      must(await client.rpc("archive_task_with_progress", { p_task_id: row.id }), "görev arşivleme");
    });
  }
  return `${rows.length} görev ${dryRun ? "arşivlenecek" : "arşivlendi"}`;
}

async function resetRecurring(client: TestAccountClient) {
  const titles = SEED_RECURRING.map((rule) => rule.title);
  const rules = rowsOf(await client.from("task_recurrences").select("id,stopped_at").in("title", titles), "tekrar okuma");
  const ruleIds = rules.map((rule) => rule.id);
  let stopped = 0;

  for (const rule of rules) {
    if (rule.stopped_at) continue;
    stopped += await apply(1, async () => {
      must(await client.rpc("stop_task_recurrence", { p_recurrence_id: rule.id }), "tekrar durdurma");
    });
  }

  // Durdurma yarından sonraki dokunulmamış örnekleri siler; kalan (bugün, geçmiş, değiştirilmiş) örnekler arşivlenir.
  const occurrences = ruleIds.length
    ? rowsOf(await client.from("tasks").select("id").in("recurrence_id", ruleIds).neq("status", "archived"), "tekrar örneği okuma")
    : [];
  for (const occurrence of occurrences) {
    await apply(1, async () => {
      must(await client.rpc("archive_task_with_progress", { p_task_id: occurrence.id }), "tekrar örneği arşivleme");
    });
  }

  return `${stopped} kural ${dryRun ? "durdurulacak" : "durduruldu"}, ${occurrences.length} örnek ${dryRun ? "arşivlenecek" : "arşivlendi"}`;
}

async function resetMeals(client: TestAccountClient) {
  const rows = rowsOf(await client.from("meal_entries").select("id").eq("raw_input", SEED_MEAL_RAW_INPUT), "öğün okuma");
  for (const row of rows) {
    await apply(1, async () => {
      must(await client.rpc("delete_meal_entry", { p_entry_id: row.id }), "öğün silme");
    });
  }
  return `${rows.length} kalem ${verb()}`;
}

async function resetWater(client: TestAccountClient, userId: string) {
  const rows = rowsOf(await client.from("water_logs").select("id,logged_on"), "su okuma").filter((row) => isSeedWaterLog(userId, row));
  for (const row of rows) {
    await apply(1, async () => {
      must(await client.rpc("delete_water_log", { p_log_id: row.id }), "su silme");
    });
  }
  return `${rows.length} kayıt ${verb()}`;
}

async function resetWeight(client: TestAccountClient) {
  const rows = rowsOf(await client.from("weight_logs").select("logged_on,weight_kg"), "kilo okuma").filter(isSeedWeightLog);
  for (const row of rows) {
    await apply(1, async () => {
      must(await client.rpc("delete_weight_log", { p_logged_on: row.logged_on }), "kilo silme");
    });
  }
  return `${rows.length} kayıt ${verb()}`;
}

async function resetRecipe(client: TestAccountClient) {
  const rows = rowsOf(await client.from("foods").select("id").eq("source", "recipe").eq("name", SEED_RECIPE.p_name), "tarif okuma");
  for (const row of rows) {
    await apply(1, async () => {
      must(await client.rpc("delete_food", { p_food_id: row.id }), "tarif silme");
    });
  }
  return `${rows.length} tarif ${verb()}`;
}

async function resetSavedMeal(client: TestAccountClient) {
  const rows = rowsOf(await client.from("saved_meals").select("id").eq("name", SEED_SAVED_MEAL.p_name), "kayıtlı öğün okuma");
  for (const row of rows) {
    await apply(1, async () => {
      must(await client.rpc("delete_saved_meal", { p_saved_meal_id: row.id }), "kayıtlı öğün silme");
    });
  }
  return `${rows.length} kayıtlı öğün ${verb()}`;
}

async function resetWeather(client: TestAccountClient) {
  const row = must(await client.from("weather_locations").select("place_id,name").maybeSingle(), "hava konumu okuma");
  if (!row) return "konum yok";
  if (!isSeedWeather(row)) return "başka konum, dokunulmadı";
  await apply(1, async () => {
    must(await client.rpc("delete_weather_location"), "hava konumu silme");
  });
  return `İstanbul ${verb()}`;
}

async function resetMemory(client: TestAccountClient) {
  const row = must(await client.from("user_memory_documents").select("content,version").maybeSingle(), "bellek okuma");
  if (!row || row.content !== SEED_MEMORY) return "seed metni yok, dokunulmadı";
  await apply(1, async () => {
    must(
      await client.rpc("save_memory_document", { p_expected_version: row.version, p_content: "", p_ops: [], p_source: "settings" }),
      "bellek boşaltma",
    );
  });
  return dryRun ? "boşaltılacak" : "boşaltıldı";
}

async function main() {
  const { client, account } = await openTestAccountClient();
  console.log(`[test-hesabı] doğrulandı (sabit test hesabı, gerçek hesap değil, sunucu işareti var).${dryRun ? " Deneme: hiçbir şey yazılmaz." : ""}`);

  const steps: Array<[string, () => Promise<string>]> = [
    ["görevler", () => resetTasks(client, account.userId)],
    ["tekrarlayan görevler", () => resetRecurring(client)],
    ["öğünler", () => resetMeals(client)],
    ["su", () => resetWater(client, account.userId)],
    ["kilo", () => resetWeight(client)],
    ["tarif", () => resetRecipe(client)],
    ["kayıtlı öğün", () => resetSavedMeal(client)],
    ["hava konumu", () => resetWeather(client)],
    ["bellek", () => resetMemory(client)],
  ];

  let failed = 0;
  for (const [name, run] of steps) {
    try {
      console.log(`  ${name}: ${await run()}`);
    } catch (error) {
      if (error instanceof LiveSessionError) throw error;
      failed += 1;
      console.error(`  ${name}: HATA ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  console.log("  geri alınmayanlar: beslenme profili, onboarding, görev etiketleri (RPC'si yok ya da durum bilgisi).");
  if (failed > 0) {
    console.error(`[test-hesabı] ${failed} adım hata verdi.`);
    process.exitCode = 1;
  }
}

try {
  await main();
} catch (error) {
  if (!(error instanceof LiveSessionError)) throw error;
  console.error(error.message);
  process.exitCode = EXIT_CODES[error.kind];
}
