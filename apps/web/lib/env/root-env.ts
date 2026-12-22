import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";

type Env = Record<string, string | undefined>;

// Next yalnız apps/web altındaki .env dosyalarını yükler ve `@next/env` önbelleği ikinci bir
// loadEnvConfig çağrısını yok sayar. Kökteki ortak dosyalar burada, Next'in dosya sırasıyla ve
// yalnız henüz tanımsız anahtarlar için yüklenir: process env > apps/web/.env* > kök .env*.
// Next'in aksine `$VAR` genişletmesi yapılmaz.
export function loadRootEnv(rootDir: string, env: Env = process.env) {
  const mode = env.NODE_ENV === "test" ? "test" : env.NODE_ENV === "development" ? "development" : "production";
  const files = [`.env.${mode}.local`, ...(mode === "test" ? [] : [".env.local"]), `.env.${mode}`, ".env"];
  const loadedFiles: string[] = [];

  for (const file of files) {
    const path = join(rootDir, file);

    if (!existsSync(path)) {
      continue;
    }

    // PowerShell 5.1 UTF-8 yazımı BOM ekler; Next BOM'u yok sayar, parseEnv ilk anahtarı bozar.
    const contents = readFileSync(path, "utf8").replace(/^\uFEFF/, "");

    for (const [key, value] of Object.entries(parseEnv(contents))) {
      if (env[key] === undefined) {
        env[key] = value;
      }
    }

    loadedFiles.push(file);
  }

  return loadedFiles;
}
