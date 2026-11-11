import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Uygulama kodunda `process` adı yerel bağ (değişken, fonksiyon, parametre, import) olarak kullanılmaz.
//
// Neden: Next'in üretim sunucu derlemesi (webpack; `experimental.optimizeServerReact` varsayılan açık) her
// `useEffect(...)` / `useLayoutEffect(...)` çağrısını `process.env.__NEXT_PRIVATE_MINIMIZE_MACRO_FALSE && useEffect(...)`
// yapar; küçültücü bu ifadeyi yalnız global `process` için false'a çevirip effect'i sunucu çıktısından atar. Kapsamda
// `process` adlı yerel bir bağ varsa eklenen `process` ona bağlanır: bağın tanımından önceki effect sunucu çiziminde
// "Cannot access 'process' before initialization" fırlatır (sayfa 500 döner, boş kabuk), sonraki effect'te
// `process.env` undefined olur. `process.env.NEXT_PUBLIC_*` gömmesi de aynı kapsam kuralıyla çalışır. 2026-11'de
// use-water-log'daki `const process = useCallback(...)` Beslenme'yi webpack üretim derlemesinde böyle düşürüyordu.

const WEB_ROOT = fileURLToPath(new URL("../../", import.meta.url));
const REPO_ROOT = join(WEB_ROOT, "..", "..");
const SCAN_ROOTS = [
  { dir: WEB_ROOT, recursive: false },
  { dir: join(WEB_ROOT, "app"), recursive: true },
  { dir: join(WEB_ROOT, "components"), recursive: true },
  { dir: join(WEB_ROOT, "lib"), recursive: true },
  // Next bu paketi de derler (transpilePackages).
  { dir: join(REPO_ROOT, "packages", "shared", "src"), recursive: true },
];
const SOURCE = /\.(?:[cm]?[jt]s|[jt]sx)$/;

function sourceFiles({ dir, recursive }) {
  return readdirSync(dir, { withFileTypes: true, recursive })
    .filter((entry) => entry.isFile() && SOURCE.test(entry.name) && !entry.name.endsWith(".d.ts"))
    .map((entry) => join(entry.parentPath, entry.name));
}

function isBindingName(node) {
  const parent = node.parent;
  if (!parent || parent.name !== node) return false;
  return (
    ts.isVariableDeclaration(parent) ||
    ts.isBindingElement(parent) ||
    ts.isParameter(parent) ||
    ts.isFunctionDeclaration(parent) ||
    ts.isFunctionExpression(parent) ||
    ts.isClassDeclaration(parent) ||
    ts.isClassExpression(parent) ||
    ts.isEnumDeclaration(parent) ||
    ts.isImportClause(parent) ||
    ts.isImportSpecifier(parent) ||
    ts.isNamespaceImport(parent) ||
    ts.isImportEqualsDeclaration(parent)
  );
}

/** Kaynakta `process` adlı yerel bağların satır numaraları (1 tabanlı). */
function processBindings(text, fileName = "source.tsx") {
  const kind = /\.[jt]sx$/.test(fileName) ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, kind);
  const lines = [];
  const visit = (node) => {
    if (ts.isIdentifier(node) && node.text === "process" && isBindingName(node)) {
      lines.push(source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return lines;
}

test("processBindings yerel `process` bağlarını bulur, global process kullanımını saymaz", () => {
  assert.deepEqual(processBindings("const process = useCallback(async () => {}, []);"), [1]);
  assert.deepEqual(processBindings("function f() {}\nfunction process() {}"), [2]);
  assert.deepEqual(processBindings("const run = (process: number) => process;"), [1]);
  assert.deepEqual(processBindings("const { process } = value;\nimport { process as p } from 'x';"), [1]);
  assert.deepEqual(processBindings("import process from 'node:process';"), [1]);
  assert.deepEqual(
    processBindings("const url = process.env.NEXT_PUBLIC_X;\nconst o = { process: 1 };\nclass A { process() {} }\nconst { process: renamed } = o;"),
    [],
  );
});

test("uygulama kodunda `process` adlı yerel bağ yok (Next sunucu effect makrosu ve env gömmesi global process'e bağlanmalı)", () => {
  const files = SCAN_ROOTS.flatMap(sourceFiles).map((file) => relative(REPO_ROOT, file).split(sep).join("/"));
  assert.ok(files.includes("apps/web/components/nutrition/use-water-log.ts"), "tarama Beslenme hook'larını kapsamalı");
  assert.ok(files.includes("apps/web/proxy.ts"), "tarama apps/web kökündeki dosyaları kapsamalı");
  const found = files.flatMap((file) =>
    processBindings(readFileSync(join(REPO_ROOT, file), "utf8"), file).map((line) => `${file}:${line}`),
  );
  assert.deepEqual(found, [], `\`process\` adını yerel bağ olarak kullanmayın; şu bağları yeniden adlandırın:\n${found.join("\n")}`);
});
