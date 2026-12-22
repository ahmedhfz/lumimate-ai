import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { loadRootEnv } from "../../lib/env/root-env.ts";

function withRootDir(files, run) {
  const dir = mkdtempSync(join(tmpdir(), "lumimate-root-env-"));

  try {
    for (const [name, contents] of Object.entries(files)) {
      writeFileSync(join(dir, name), contents);
    }

    run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("kök env yalnız tanımsız anahtarları doldurur; Next dosya sırası korunur", () => {
  withRootDir(
    {
      ".env.development.local": "MODE_KEY=development-local\n",
      ".env.local": "ROOT_ONLY=local\nSHARED=root\nEMPTY=root\n",
      ".env.development": "MODE_KEY=development\nDEV_ONLY=development\n",
      ".env.production": "PROD_ONLY=production\n",
      ".env": "\uFEFFBOM_FIRST=bom\r\nROOT_ONLY=dotenv\r\nDOTENV_ONLY=dotenv\r\n",
    },
    (dir) => {
      // SHARED ve EMPTY, Next'in apps/web'den ya da process env'den yüklediği değerleri temsil eder.
      const env = { NODE_ENV: "development", SHARED: "web", EMPTY: "" };
      const loadedFiles = loadRootEnv(dir, env);

      assert.deepEqual(loadedFiles, [".env.development.local", ".env.local", ".env.development", ".env"]);
      assert.equal(env.ROOT_ONLY, "local");
      assert.equal(env.DOTENV_ONLY, "dotenv");
      assert.equal(env.BOM_FIRST, "bom");
      assert.equal(env.MODE_KEY, "development-local");
      assert.equal(env.DEV_ONLY, "development");
      assert.equal(env.SHARED, "web");
      assert.equal(env.EMPTY, "");
      assert.equal(env.PROD_ONLY, undefined);
    },
  );
});

test("NODE_ENV boşsa production dosyaları okunur, test modunda .env.local atlanır", () => {
  withRootDir(
    {
      ".env.local": "LOCAL_ONLY=local\n",
      ".env.production": "PROD_ONLY=production\n",
      ".env.test": "TEST_ONLY=test\n",
    },
    (dir) => {
      const productionEnv = {};
      assert.deepEqual(loadRootEnv(dir, productionEnv), [".env.local", ".env.production"]);
      assert.equal(productionEnv.PROD_ONLY, "production");

      const testEnv = { NODE_ENV: "test" };
      assert.deepEqual(loadRootEnv(dir, testEnv), [".env.test"]);
      assert.equal(testEnv.LOCAL_ONLY, undefined);
    },
  );
});
