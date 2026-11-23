import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

let cachedRoot: string | undefined;

/**
 * Monorepo kökü (`workspaces` alanlı package.json), çalışma dizininden yukarı aranır. `import.meta` kullanılmaz: bu
 * modüller kökteki CommonJS e2e spec'lerinden de (tests/e2e/responsive.spec.ts) yüklenir.
 */
export function repoRoot() {
  if (cachedRoot) return cachedRoot;

  for (let dir = resolve(process.cwd()); ; dir = dirname(dir)) {
    const manifest = join(dir, "package.json");
    if (existsSync(manifest)) {
      try {
        if ((JSON.parse(readFileSync(manifest, "utf8")) as { workspaces?: unknown }).workspaces) return (cachedRoot = dir);
      } catch {
        // Okunamayan manifest: bir üst dizine bak.
      }
    }
    if (dirname(dir) === dir) return (cachedRoot = resolve(process.cwd()));
  }
}
