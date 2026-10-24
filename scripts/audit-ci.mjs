import { spawnSync } from "node:child_process";

const ALLOWED_ADVISORIES = new Map([
  [
    "GHSA-w3rx-r6r6-pgpr",
    "image-size ICNS DoS: patched release yok; paket yalnizca Metro bundle arac zincirinde kullaniliyor.",
  ],
  [
    "GHSA-5p2g-fcmc-qvqq",
    "image-size JXL/HEIF DoS: patched release yok; paket yalnizca Metro bundle arac zincirinde kullaniliyor.",
  ],
  [
    "GHSA-vfj7-8cjw-p6xm",
    "braces stack-exhaustion DoS: patched release yok; paket yalnizca tailwindcss/Metro build zincirinde guvenilir glob'larla kullaniliyor.",
  ],
  [
    "GHSA-86w9-cpqp-85rv",
    "node-forge RSA imza dogrulama bypass'i: patched release yok; paket yalnizca Expo CLI arac zincirinde, app bundle'inda yok.",
  ],
  [
    "GHSA-mrhx-c7xc-m3w5",
    "zod buyuk koleksiyon dogrulama bellek tuketimi: 3.x icin patched release yok; etkilenen tek kopya Expo CLI arac zincirindeki zod@3, web zod@4.6.6+ kullaniyor.",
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
