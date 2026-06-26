import { createClient } from "@supabase/supabase-js";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

loadLocalEnv(resolve(process.cwd(), ".env.local"));
loadLocalEnv(resolve(process.cwd(), "apps/mobile/.env.local"));
applyMobileEnvFallbacks();

const requiredEnv = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "E2E_USER_EMAIL",
  "E2E_USER_PASSWORD",
];

for (const name of requiredEnv) {
  if (!process.env[name]) {
    fail(`missing_env:${name}`);
  }
}

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const primaryEmail = process.env.E2E_USER_EMAIL;
const primaryPassword = process.env.E2E_USER_PASSWORD;
const secondaryEmail = process.env.E2E_SECOND_USER_EMAIL;
const secondaryPassword = process.env.E2E_SECOND_USER_PASSWORD;

const clientOptions = {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
};

const primaryClient = createClient(supabaseUrl, supabaseAnonKey, clientOptions);
const anonClient = createClient(supabaseUrl, supabaseAnonKey, clientOptions);

const results = [];
const todayKey = getIstanbulDateKey();
const title = `M8 mobile hosted smoke ${Date.now()}`;
const updatedTitle = `${title} updated`;
let taskId = null;

try {
  await signIn(primaryClient, primaryEmail, primaryPassword);
  results.push("login:pass");

  await expectNoError(primaryClient.rpc("bootstrap_user"), "bootstrap_user_failed");
  results.push("bootstrap_user:pass");

  const anonBootstrap = await anonClient.rpc("bootstrap_user");
  assert(anonBootstrap.error, "anon_bootstrap_unexpected_success");
  results.push("anon_bootstrap_rejected:pass");

  const created = await primaryClient.rpc("create_task_with_label", {
    p_title: title,
    p_description: "M8 mobile hosted smoke temporary task",
    p_category: "M8Smoke",
    p_color: "purple",
    p_priority: "medium",
    p_due_date: todayKey,
    p_start_time: "09:00",
    p_end_time: "10:00",
  });

  assert(!created.error && created.data, "create_task_failed");
  taskId = created.data;
  results.push("create_task_with_label:pass");

  const readCreated = await primaryClient
    .from("tasks")
    .select("id,title,status,due_date,start_time,end_time")
    .eq("id", taskId)
    .maybeSingle();

  assert(!readCreated.error && readCreated.data?.title === title, "read_created_task_failed");
  results.push("read_created_task:pass");

  await expectNoError(
    primaryClient.rpc("update_task_with_label", {
      p_task_id: taskId,
      p_title: updatedTitle,
      p_description: "M8 mobile hosted smoke temporary task updated",
      p_category: "M8SmokeUpdated",
      p_color: "blue",
      p_priority: "high",
      p_due_date: todayKey,
      p_start_time: "10:00",
      p_end_time: "11:00",
    }),
    "update_task_failed",
  );
  results.push("update_task_with_label:pass");

  await expectNoError(
    primaryClient.rpc("set_task_completion", {
      p_task_id: taskId,
      p_completed: true,
    }),
    "complete_task_failed",
  );

  const readCompleted = await primaryClient.from("tasks").select("status,completed_at").eq("id", taskId).maybeSingle();
  assert(!readCompleted.error && readCompleted.data?.status === "done", "read_completed_task_failed");
  results.push("complete_task:pass");

  await expectNoError(
    primaryClient.rpc("set_task_completion", {
      p_task_id: taskId,
      p_completed: true,
    }),
    "duplicate_complete_failed",
  );
  results.push("duplicate_complete_idempotent:pass");

  await expectNoError(
    primaryClient.rpc("set_task_completion", {
      p_task_id: taskId,
      p_completed: false,
    }),
    "uncomplete_task_failed",
  );

  const readUncompleted = await primaryClient.from("tasks").select("status,completed_at").eq("id", taskId).maybeSingle();
  assert(!readUncompleted.error && readUncompleted.data?.status !== "done", "read_uncompleted_task_failed");
  results.push("uncomplete_task:pass");

  const anonRead = await anonClient.from("tasks").select("id").eq("id", taskId);
  assert(anonRead.error || (Array.isArray(anonRead.data) && anonRead.data.length === 0), "anon_task_read_visible");
  results.push("anon_task_read_rejected_or_empty:pass");

  if (secondaryEmail && secondaryPassword) {
    const secondaryClient = createClient(supabaseUrl, supabaseAnonKey, clientOptions);
    await signIn(secondaryClient, secondaryEmail, secondaryPassword);

    await expectError(
      secondaryClient.rpc("set_task_completion", {
        p_task_id: taskId,
        p_completed: true,
      }),
      "cross_user_complete_unexpected_success",
    );

    await expectError(
      secondaryClient.rpc("update_task_with_label", {
        p_task_id: taskId,
        p_title: `${updatedTitle} cross user`,
        p_description: null,
        p_category: "M8Smoke",
        p_color: "purple",
        p_priority: "medium",
        p_due_date: todayKey,
        p_start_time: "09:00",
        p_end_time: "10:00",
      }),
      "cross_user_update_unexpected_success",
    );

    await expectError(
      secondaryClient.rpc("delete_task_with_progress", {
        p_task_id: taskId,
      }),
      "cross_user_delete_unexpected_success",
    );

    await secondaryClient.auth.signOut();
    results.push("cross_user_task_mutation_rejected:pass");
  } else {
    results.push("cross_user_task_mutation_rejected:skipped_missing_second_user");
  }

  await expectNoError(primaryClient.rpc("delete_task_with_progress", { p_task_id: taskId }), "delete_task_failed");
  taskId = null;
  results.push("delete_task_with_progress:pass");

  console.log(results.join("\n"));
} catch (error) {
  console.error("m8_mobile_hosted_smoke:fail");
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally {
  if (taskId) {
    const cleanup = await primaryClient.rpc("delete_task_with_progress", { p_task_id: taskId });
    console.log(`cleanup:${cleanup.error ? "failed" : "pass"}`);
  }

  await primaryClient.auth.signOut();
}

function loadLocalEnv(filePath) {
  if (!existsSync(filePath)) return;

  for (const line of readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();

    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) {
      continue;
    }

    const separatorIndex = trimmed.indexOf("=");
    const key = trimmed.slice(0, separatorIndex).trim();
    const value = trimmed.slice(separatorIndex + 1).trim().replace(/^['"]|['"]$/g, "");

    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}

function applyMobileEnvFallbacks() {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.EXPO_PUBLIC_SUPABASE_URL) {
    process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
  }

  if (!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY && process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY) {
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  }
}

async function signIn(client, email, password) {
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  assert(!error && data.session, "login_failed");
}

async function expectNoError(promise, message) {
  const result = await promise;
  assert(!result.error, message);
  return result;
}

async function expectError(promise, message) {
  const result = await promise;
  assert(result.error, message);
  return result;
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function fail(message) {
  console.error("m8_mobile_hosted_smoke:fail");
  console.error(message);
  process.exit(1);
}

function getIstanbulDateKey() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}
