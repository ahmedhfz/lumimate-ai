import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Vercel (kök `apps/web`) doğrudan `turbo run build` çalıştırır; kök `package.json`'daki pre-script'ler orada çalışmaz.
// Env denetimi bu yüzden web'in kendi build komutundadır ve turbo görevi içinde koşar. Turbo strict env modunda
// görevin göremediği değişkeni denetim de göremez: denetlenen her sunucu değişkeni turbo build `env` listesinde olmalı.
// `NEXT_PUBLIC_*` turbo'nun Next.js çıkarımıyla kendiliğinden görünür; `EXPO_PUBLIC_*` web derlemesini ilgilendirmez;
// `E2E_*` yalnız release modunda zorunludur.
const ROOT = new URL("../../../../", import.meta.url);
const readText = (path) => readFileSync(new URL(path, ROOT), "utf8");
const readJson = (path) => JSON.parse(readText(path));

test("web build komutu önce env denetimini çalıştırır", () => {
  const { build } = readJson("apps/web/package.json").scripts;
  assert.equal(build, "node ../../scripts/validate-env.mjs build && next build");
});

test("validate-env'in okuduğu sunucu değişkenleri turbo build görevine görünür, script görevin girdisidir", () => {
  const buildTask = readJson("turbo.json").tasks.build;
  const checkedKeys = new Set(readText("scripts/validate-env.mjs").match(/(?<=")[A-Z][A-Z0-9_]{2,}(?=")/g));
  const serverKeys = [...checkedKeys].filter((key) => !/^(NEXT_PUBLIC_|EXPO_PUBLIC_|E2E_)/.test(key));

  assert.ok(serverKeys.includes("INTEGRATION_TOKEN_KEY"), "anahtar listesi script'ten okunamadı");
  const missing = serverKeys.filter((key) => !buildTask.env.includes(key));
  assert.deepEqual(missing, [], `turbo.json tasks.build.env eksik: ${missing.join(", ")}`);
  assert.ok(buildTask.inputs.includes("$TURBO_DEFAULT$"));
  assert.ok(buildTask.inputs.includes("$TURBO_ROOT$/scripts/validate-env.mjs"));
});
