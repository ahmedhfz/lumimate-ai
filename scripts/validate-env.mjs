const MODES = {
  build: [],
  runtime: [
    "NEXT_PUBLIC_SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    "ANTHROPIC_API_KEY",
  ],
  release: [
    "NEXT_PUBLIC_SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    "ANTHROPIC_API_KEY",
    "NEXT_PUBLIC_SENTRY_DSN",
    "SENTRY_AUTH_TOKEN",
    "SENTRY_ORG",
    "SENTRY_PROJECT",
    "E2E_BASE_URL",
    "E2E_USER_EMAIL",
    "E2E_USER_PASSWORD",
  ],
};

const mode = process.argv[2];

if (!(mode in MODES)) {
  console.error("Env doğrulama modu build, runtime veya release olmalıdır.");
  process.exit(2);
}

const problems = [];
const nodeMajor = Number(process.versions.node.split(".")[0]);

if (nodeMajor !== 24) {
  problems.push("Node.js 24.x kullanılmalıdır");
}

for (const key of MODES[mode]) {
  if (!process.env[key]?.trim()) {
    problems.push(`Eksik environment key: ${key}`);
  }
}

const forbiddenPublicKeys = [
  "NEXT_PUBLIC_ANTHROPIC_API_KEY",
  "NEXT_PUBLIC_SENTRY_AUTH_TOKEN",
  "NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY",
  "NEXT_PUBLIC_VAPID_PRIVATE_KEY",
  "NEXT_PUBLIC_PUSH_DISPATCH_SECRET",
  "EXPO_PUBLIC_ANTHROPIC_API_KEY",
  "EXPO_PUBLIC_SENTRY_AUTH_TOKEN",
  "EXPO_PUBLIC_SUPABASE_SERVICE_ROLE_KEY",
  "EXPO_PUBLIC_VAPID_PRIVATE_KEY",
  "EXPO_PUBLIC_PUSH_DISPATCH_SECRET",
];

// Hatırlatma bildirimleri (web push) opsiyoneldir: hiçbiri yoksa özellik kapalıdır. Biri tanımlıysa hepsi gerekir.
// VAPID_PRIVATE_KEY ve PUSH_DISPATCH_SECRET yalnız sunucudadır; subject kişisel e-posta olarak repoya yazılmaz.
const pushKeys = ["NEXT_PUBLIC_VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT", "PUSH_DISPATCH_SECRET"];
const definedPushKeys = pushKeys.filter((key) => process.env[key]?.trim());

if (definedPushKeys.length > 0) {
  for (const key of pushKeys) {
    if (!definedPushKeys.includes(key)) {
      problems.push(`Bildirim env'i eksik (biri tanımlıysa hepsi gerekir): ${key}`);
    }
  }

  const subject = process.env.VAPID_SUBJECT?.trim();
  if (subject && !/^(mailto:|https:\/\/)/.test(subject)) {
    problems.push("VAPID_SUBJECT mailto: ya da https:// ile başlamalıdır");
  }

  const dispatchSecret = process.env.PUSH_DISPATCH_SECRET?.trim();
  if (dispatchSecret && dispatchSecret.length < 32) {
    problems.push("PUSH_DISPATCH_SECRET en az 32 karakter olmalıdır");
  }
}

for (const key of forbiddenPublicKeys) {
  if (process.env[key]?.trim()) {
    problems.push(`Secret public environment alanında tanımlanamaz: ${key}`);
  }
}

for (const key of ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SENTRY_DSN", "E2E_BASE_URL"]) {
  const value = process.env[key]?.trim();

  if (value && !isHttpUrl(value)) {
    problems.push(`Geçersiz URL environment key: ${key}`);
  }
}

if (mode === "release") {
  const e2eBaseUrl = process.env.E2E_BASE_URL?.trim();

  if (e2eBaseUrl && /localhost|127\.0\.0\.1/i.test(e2eBaseUrl)) {
    problems.push("Release smoke E2E_BASE_URL hosted bir HTTPS adresi olmalıdır");
  }
}

if (problems.length > 0) {
  for (const problem of problems) {
    console.error(`- ${problem}`);
  }

  process.exit(1);
}

console.log(`Environment doğrulaması geçti: ${mode}`);

function isHttpUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}
