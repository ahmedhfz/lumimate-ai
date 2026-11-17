import { spawnSync } from "node:child_process";

const ALLOWED_ADVISORIES = new Map([
  [
    "GHSA-w3rx-r6r6-pgpr",
    "image-size ICNS DoS: 1.x icin patched release yok (yama 2.0.3+, metro ^1 istiyor); paket yalnizca Metro bundle arac zincirinde kullaniliyor.",
  ],
  [
    "GHSA-5p2g-fcmc-qvqq",
    "image-size JXL/HEIF DoS: 1.x icin patched release yok (yama 2.0.3+, metro ^1 istiyor); paket yalnizca Metro bundle arac zincirinde kullaniliyor.",
  ],
  [
    "GHSA-mrhx-c7xc-m3w5",
    "zod buyuk koleksiyon dogrulama bellek tuketimi: 3.x icin patched release yok; etkilenen tek kopya Expo CLI arac zincirindeki zod@3, web zod@4.6.6+ kullaniyor.",
  ],
  [
    "GHSA-fc5q-39xc-vjpf",
    "picomatch extglob ReDoS (2026-11-17): yamali surum henuz yok (etkilenen aralik <=4.0.7, en yeni surum 4.0.7). Acik, saldirganin glob DESENINI vermesini gerektirir; repoda picomatch yalnizca derleme/arac zincirinde (Expo CLI, Metro, Rollup, tinyglobby, chokidar/micromatch) sabit desenlerle calisir, kullanici girdisi desen olarak verilmez. Yamali surum cikinca guncellenip bu istisna kaldirilacak.",
  ],
]);

const severityRank = {
  info: 0,
  low: 1,
  moderate: 2,
  high: 3,
  critical: 4,
};

const npmCliPath = process.env.npm_execpath;
if (!npmCliPath) {
  console.error("npm CLI yolu bulunamadi.");
  process.exit(1);
}

const result = spawnSync(process.execPath, [npmCliPath, "audit", "--json"], {
  encoding: "utf8",
});

if (result.error) {
  console.error("npm audit calistirilamadi:", result.error.message);
  process.exit(1);
}

let report;
try {
  report = JSON.parse(result.stdout);
} catch {
  console.error("npm audit JSON ciktisi okunamadi.");
  if (result.stderr) console.error(result.stderr.trim());
  process.exit(1);
}

const blockingAdvisories = [];
const acceptedAdvisories = [];

for (const vulnerability of Object.values(report.vulnerabilities ?? {})) {
  for (const advisory of vulnerability.via ?? []) {
    if (typeof advisory === "string") continue;
    if ((severityRank[advisory.severity] ?? 0) < severityRank.high) continue;

    const advisoryId = advisory.url?.split("/").at(-1) ?? String(advisory.source);
    const acceptedReason = ALLOWED_ADVISORIES.get(advisoryId);

    if (acceptedReason) {
      acceptedAdvisories.push({ advisoryId, name: advisory.name, reason: acceptedReason });
    } else {
      blockingAdvisories.push({
        advisoryId,
        name: advisory.name,
        severity: advisory.severity,
        title: advisory.title,
      });
    }
  }
}

for (const advisory of acceptedAdvisories) {
  console.warn(`Kabul edilen gecici audit istisnasi: ${advisory.advisoryId} (${advisory.name})`);
  console.warn(`Gerekce: ${advisory.reason}`);
}

// Artik raporlanmayan istisna allowlist'te kalirsa advisory geri geldiginde sessizce kabul edilir.
const reportedAllowedIds = new Set(acceptedAdvisories.map((advisory) => advisory.advisoryId));
for (const advisoryId of ALLOWED_ADVISORIES.keys()) {
  if (!reportedAllowedIds.has(advisoryId)) {
    console.warn(`Artik raporlanmayan audit istisnasi: ${advisoryId}; scripts/audit-ci.mjs ve DEPENDENCY_AUDIT_PLAN.md'den kaldirin.`);
  }
}

if (blockingAdvisories.length > 0) {
  console.error("CI'i durduran high/critical advisory bulundu:");
  for (const advisory of blockingAdvisories) {
    console.error(
      `- ${advisory.advisoryId} ${advisory.name} [${advisory.severity}]: ${advisory.title}`,
    );
  }
  process.exit(1);
}

const counts = report.metadata?.vulnerabilities ?? {};
console.log(
  `Audit tamamlandi: critical=${counts.critical ?? 0}, high=${counts.high ?? 0}, ` +
    `moderate=${counts.moderate ?? 0}, kabul_edilen=${acceptedAdvisories.length}.`,
);
