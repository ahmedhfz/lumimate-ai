// Ajan test hesabına örnek veri yazar: `npm run test-account:seed`.
//
// Yalnız doğrulanmış test hesabıyla (client.ts: yenileme + assertTestAccount + istek bekçisi) ve yalnız uygulamanın
// mevcut RPC'leriyle yazar (RLS/RPC sahiplik sınırları aynen; service-role yok). Tekrar koşmak çoğaltmaz: her adım önce
// okur, olanı atlar (seed görevlerinin tarihini bugüne göre ayarlar; adı, notu, önceliği ya da saati değişmiş seed
// görevini örnekteki hâline döndürür, saatsiz görevi yine saatsiz yapar). Kullanıcının/ajanın değiştirdiği kayıtların
// (beslenme profili, başka hava konumu, dolu bellek, o günün başka kilosu) üstüne yazılmaz.
//
// Çıkış kodu: 0 tamam, 1 bir ya da daha çok adım hata verdi (diğerleri yine koşar), 2/3/4/5 oturum/ağ/ayar/kimlik
// (session-store.ts > EXIT_CODES; kimlik hatasında hiçbir şey yazılmaz).

import { LiveSessionError, EXIT_CODES } from "../session-store.ts";
import { openTestAccountClient, type TestAccountClient } from "./client.ts";
import {
  addDays,
  istanbulDateKey,
  SEED_MEAL_DAYS,
  SEED_MEAL_RAW_INPUT,
  SEED_MEMORY,
  SEED_NUTRITION_PROFILE,
  SEED_ONBOARDING_ANSWERS,
  SEED_ONBOARDING_PREVIEW,
  SEED_RECIPE,
  SEED_RECURRING,
  SEED_SAVED_MEAL,
  SEED_TASKS,
  SEED_WATER_DAYS,
  SEED_WEATHER,
  SEED_WEIGHT_DAY_OFFSETS,
  seedId,
  seedTaskNeedsUpdate,
  seedTaskValues,
  seedWaterId,
  seedWeightFor,
  type DateKey,
} from "./seed-data.ts";

type PgError = { code?: string; message?: string } | null;

/** PostgREST/RPC hatası: yalnız kod ve mesaj (ayrıntı/ipucu veri taşıyabilir, basılmaz). */
function must<T>(result: { data: T; error: PgError }, label: string): T {
  if (result.error) throw new Error(`${label}: ${result.error.message ?? "hata"} (${result.error.code ?? "?"})`);
  return result.data;
}

/** Satır listesi okuması: hata fırlar, boş sonuç []. */
function rowsOf<T>(result: { data: T[] | null; error: PgError }, label: string): T[] {
  return must(result, label) ?? [];
}

async function seedOnboarding(client: TestAccountClient, userId: string) {
  const profile = must(await client.from("profiles").select("onboarding_completed").eq("id", userId).maybeSingle(), "profil");
  if (profile?.onboarding_completed) return "zaten tamamlanmış";

  const now = Date.now();
  must(
    await client.rpc("complete_onboarding", {
      p_draft_id: seedId(userId, "onboarding"),
      p_schema_version: 1,
      p_answers: SEED_ONBOARDING_ANSWERS,
      p_preview: SEED_ONBOARDING_PREVIEW,
      p_source_platform: "web",
      p_draft_created_at: new Date(now).toISOString(),
      p_draft_expires_at: new Date(now + 24 * 60 * 60_000).toISOString(),
    }),
    "complete_onboarding",
  );
  return "tamamlandı";
}

async function seedTasks(client: TestAccountClient, userId: string, today: DateKey) {
  const ids = SEED_TASKS.map((task) => seedId(userId, "task", task.key));
  const rows = rowsOf(
    await client.from("tasks").select("id,status,due_date,title,start_time,end_time,description,priority").in("id", ids),
    "görev okuma",
  );
  const existing = new Map(rows.map((row) => [row.id, row]));
  const counts = { created: 0, restored: 0, moved: 0, completion: 0, kept: 0 };

  for (const [index, task] of SEED_TASKS.entries()) {
    const id = ids[index];
    const due = addDays(today, task.dayOffset);
    const row = existing.get(id);
    // Saatsiz görevde start/end null gider (seedTaskValues).
    const values = seedTaskValues(task, due);

    if (!row) {
      must(await client.rpc("create_task_with_id", { p_task_id: id, ...values }), `görev ekleme (${task.key})`);
      counts.created += 1;
      continue;
    }

    if (row.status === "archived") {
      must(await client.rpc("restore_task_with_progress", { p_task_id: id }), `görev geri alma (${task.key})`);
      counts.restored += 1;
    }
    // Tarih bugüne göre kaydıysa ya da kayıt örnekten ayrıldıysa (ad, not, öncelik, saat; ör. saatsiz görev arayüzde
    // kaydedilip 09:00 aldıysa) örneğe döner.
    if (seedTaskNeedsUpdate(row, task, due)) {
      must(await client.rpc("update_task_with_label", { p_task_id: id, ...values }), `görev düzeltme (${task.key})`);
      counts.moved += 1;
    } else if (row.status !== "archived") {
      counts.kept += 1;
    }
  }

  // Tamamlanma durumu en son: geri alınan görev eski durumuna döner, bu yüzden yeniden okunur.
  const statuses = rowsOf(await client.from("tasks").select("id,status").in("id", ids), "görev durumu");
  const statusById = new Map(statuses.map((row) => [row.id, row.status]));
  for (const [index, task] of SEED_TASKS.entries()) {
    const status = statusById.get(ids[index]);
    if (!status || status === "archived") continue;
    if (task.completed !== (status === "done")) {
      must(await client.rpc("set_task_completion", { p_task_id: ids[index], p_completed: task.completed }), `görev tamamlama (${task.key})`);
      counts.completion += 1;
    }
  }

  return `${counts.created} eklendi, ${counts.restored} geri alındı, ${counts.moved} bugüne ve örneğe göre düzeltildi (tarih, saat, ad), ${counts.completion} tamamlanma düzeltildi, ${counts.kept} aynen vardı`;
}

async function seedRecurring(client: TestAccountClient, today: DateKey) {
  const titles = SEED_RECURRING.map((rule) => rule.title);
  const rows = rowsOf(await client.from("task_recurrences").select("title").is("stopped_at", null).in("title", titles), "tekrar okuma");
  const active = new Set(rows.map((row) => row.title));
  let created = 0;

  for (const rule of SEED_RECURRING) {
    if (active.has(rule.title)) continue;
    must(
      await client.rpc("create_recurring_task", {
        p_title: rule.title,
        p_description: rule.description,
        p_category: rule.category,
        p_color: rule.color,
        p_priority: rule.priority,
        p_start_date: today,
        p_start_time: rule.start,
        p_end_time: rule.end,
        p_kind: rule.kind,
        p_weekdays: rule.weekdays,
        p_month_day: null,
        p_ends_on: null,
      }),
      `tekrar ekleme (${rule.title})`,
    );
    created += 1;
  }

  return `${created} eklendi, ${SEED_RECURRING.length - created} vardı`;
}

async function seedNutritionProfile(client: TestAccountClient, userId: string) {
  const row = must(await client.from("nutrition_profiles").select("user_id").eq("user_id", userId).maybeSingle(), "beslenme profili okuma");
  if (row) return "var, dokunulmadı";
  must(await client.rpc("upsert_nutrition_profile", { ...SEED_NUTRITION_PROFILE }), "beslenme profili");
  return "eklendi";
}

async function seedMeals(client: TestAccountClient, today: DateKey) {
  let created = 0;
  let kept = 0;

  for (const day of SEED_MEAL_DAYS) {
    const date = addDays(today, day.dayOffset);
    const rows = rowsOf(
      await client.from("meal_entries").select("id").eq("eaten_on", date).eq("raw_input", SEED_MEAL_RAW_INPUT).limit(1),
      "öğün okuma",
    );
    if (rows.length > 0) {
      kept += 1;
      continue;
    }
    must(await client.rpc("add_meal_entries", { p_eaten_on: date, p_items: day.items, p_raw_input: SEED_MEAL_RAW_INPUT }), `öğün ekleme (${date})`);
    created += 1;
  }

  return `${created} gün eklendi, ${kept} gün vardı`;
}

async function seedWater(client: TestAccountClient, userId: string, today: DateKey) {
  const planned = SEED_WATER_DAYS.flatMap((day) => {
    const date = addDays(today, day.dayOffset);
    return day.amounts.map((amount, index) => ({ id: seedWaterId(userId, date, index), date, amount }));
  });
  const rows = rowsOf(await client.from("water_logs").select("id").in("id", planned.map((log) => log.id)), "su okuma");
  const existing = new Set(rows.map((row) => row.id));
  let created = 0;

  for (const log of planned) {
    if (existing.has(log.id)) continue;
    must(await client.rpc("add_water_log_with_id", { p_log_id: log.id, p_logged_on: log.date, p_amount_ml: log.amount }), `su ekleme (${log.date})`);
    created += 1;
  }

  return `${created} eklendi, ${planned.length - created} vardı`;
}

async function seedWeight(client: TestAccountClient, today: DateKey) {
  const days = SEED_WEIGHT_DAY_OFFSETS.map((offset) => addDays(today, offset));
  const rows = rowsOf(await client.from("weight_logs").select("logged_on").in("logged_on", days), "kilo okuma");
  const existing = new Set(rows.map((row) => row.logged_on));
  let created = 0;

  for (const day of days) {
    if (existing.has(day)) continue;
    must(await client.rpc("upsert_weight_log", { p_logged_on: day, p_weight_kg: seedWeightFor(day) }), `kilo ekleme (${day})`);
    created += 1;
  }

  return `${created} eklendi, ${days.length - created} günde kayıt vardı (dokunulmadı)`;
}

async function seedRecipe(client: TestAccountClient) {
  const row = must(
    await client.from("foods").select("id").eq("source", "recipe").eq("name", SEED_RECIPE.p_name).maybeSingle(),
    "tarif okuma",
  );
  if (row) return "vardı";
  must(
    await client.rpc("save_recipe", {
      p_recipe_id: null,
      p_name: SEED_RECIPE.p_name,
      p_servings: SEED_RECIPE.p_servings,
      p_unit: SEED_RECIPE.p_unit,
      p_total_grams: SEED_RECIPE.p_total_grams,
      p_ingredients: SEED_RECIPE.p_ingredients,
    }),
    "tarif",
  );
  return "eklendi";
}

async function seedSavedMeal(client: TestAccountClient) {
  const row = must(await client.from("saved_meals").select("id").eq("name", SEED_SAVED_MEAL.p_name).maybeSingle(), "kayıtlı öğün okuma");
  if (row) return "vardı";
  must(await client.rpc("save_saved_meal", { p_saved_meal_id: null, p_name: SEED_SAVED_MEAL.p_name, p_items: SEED_SAVED_MEAL.p_items }), "kayıtlı öğün");
  return "eklendi";
}

async function seedWeather(client: TestAccountClient) {
  const row = must(await client.from("weather_locations").select("place_id").maybeSingle(), "hava konumu okuma");
  if (row) return "konum vardı, dokunulmadı";
  must(await client.rpc("save_weather_location", { ...SEED_WEATHER }), "hava konumu");
  return "İstanbul eklendi";
}

async function seedMemory(client: TestAccountClient) {
  const row = must(await client.from("user_memory_documents").select("content,version").maybeSingle(), "bellek okuma");
  if (row?.content === SEED_MEMORY) return "vardı";
  if (row && row.content.trim() !== "") return "belge dolu (seed değil), dokunulmadı";
  must(
    await client.rpc("save_memory_document", { p_expected_version: row?.version ?? 0, p_content: SEED_MEMORY, p_ops: [], p_source: "settings" }),
    "bellek",
  );
  return "eklendi";
}

async function main() {
  const { client, account } = await openTestAccountClient();
  const today = istanbulDateKey();
  console.log(`[test-hesabı] doğrulandı (sabit test hesabı, gerçek hesap değil, sunucu işareti var). Bugün: ${today}`);

  must(await client.rpc("bootstrap_user"), "bootstrap_user");

  const steps: Array<[string, () => Promise<string>]> = [
    ["onboarding", () => seedOnboarding(client, account.userId)],
    ["görevler", () => seedTasks(client, account.userId, today)],
    ["tekrarlayan görevler", () => seedRecurring(client, today)],
    ["beslenme profili", () => seedNutritionProfile(client, account.userId)],
    ["öğünler", () => seedMeals(client, today)],
    ["su", () => seedWater(client, account.userId, today)],
    ["kilo", () => seedWeight(client, today)],
    ["tarif", () => seedRecipe(client)],
    ["kayıtlı öğün", () => seedSavedMeal(client)],
    ["hava konumu", () => seedWeather(client)],
    ["bellek", () => seedMemory(client)],
  ];

  let failed = 0;
  for (const [name, run] of steps) {
    try {
      console.log(`  ${name}: ${await run()}`);
    } catch (error) {
      // Kimlik hatası bütün işi durdurur (bekçi isteği göndermedi); diğer hatalar o adımla sınırlı.
      if (error instanceof LiveSessionError) throw error;
      failed += 1;
      console.error(`  ${name}: HATA ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  if (failed > 0) {
    console.error(`[test-hesabı] ${failed} adım hata verdi.`);
    process.exitCode = 1;
  } else {
    console.log("[test-hesabı] örnek veri hazır.");
  }
}

try {
  await main();
} catch (error) {
  if (!(error instanceof LiveSessionError)) throw error;
  console.error(error.message);
  process.exitCode = EXIT_CODES[error.kind];
}
