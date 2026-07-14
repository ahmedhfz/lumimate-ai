import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";

const migrationsDirectory = resolve("supabase/migrations");
const entries = (await readdir(migrationsDirectory, { withFileTypes: true }))
  .filter((entry) => entry.isFile() && entry.name.endsWith(".sql"))
  .map((entry) => entry.name)
  .sort();

const filenamePattern = /^(\d{3}|\d{14})_[a-z0-9_]+\.sql$/;
const versions = new Set();
const problems = [];

for (const filename of entries) {
  const match = filename.match(filenamePattern);

  if (!match) {
    problems.push(`Geçersiz migration adı: ${filename}`);
    continue;
  }

  const version = match[1];

  if (versions.has(version)) {
    problems.push(`Tekrarlanan migration sürümü: ${version}`);
  }

  versions.add(version);

  const sql = await readFile(resolve(migrationsDirectory, filename), "utf8");

  if (!sql.trim()) {
    problems.push(`Boş migration dosyası: ${filename}`);
  }
}

if (entries.length === 0) {
  problems.push("Migration dosyası bulunamadı");
}

if (problems.length > 0) {
  for (const problem of problems) {
    console.error(`- ${problem}`);
  }

  process.exit(1);
}

console.log(`${entries.length} migration dosyası statik olarak doğrulandı.`);
