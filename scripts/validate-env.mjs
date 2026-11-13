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
  "NEXT_PUBLIC_GOOGLE_CALENDAR_CLIENT_SECRET",
  "NEXT_PUBLIC_INTEGRATION_TOKEN_KEY",
  "NEXT_PUBLIC_INTEGRATION_TOKEN_KEY_PREVIOUS",
  "NEXT_PUBLIC_VAPID_PRIVATE_KEY",
  "NEXT_PUBLIC_PUSH_DISPATCH_SECRET",
  "EXPO_PUBLIC_ANTHROPIC_API_KEY",
  "EXPO_PUBLIC_SENTRY_AUTH_TOKEN",
  "EXPO_PUBLIC_SUPABASE_SERVICE_ROLE_KEY",
  "EXPO_PUBLIC_GOOGLE_CALENDAR_CLIENT_SECRET",
  "EXPO_PUBLIC_INTEGRATION_TOKEN_KEY",
  "EXPO_PUBLIC_INTEGRATION_TOKEN_KEY_PREVIOUS",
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

// Lumi web araması (Anthropic sunucu tarafı web_search; arama başı ücretli). Opsiyonel ve varsayılan kapalı; yalnız
// sunucu env'idir. Tanımlıysa 0 ya da 1 olmalı (çalışma anında yalnız "1" açar: apps/web/lib/ai/web-search.ts).
// Ad tırnak içinde yazılır: build-env-gate testi denetlenen anahtarları buradan okur (turbo build env'inde olmalı).
const WEB_SEARCH_FLAG_KEY = "AI_WEB_SEARCH_ENABLED";
const webSearchFlag = process.env[WEB_SEARCH_FLAG_KEY]?.trim();

if (webSearchFlag && webSearchFlag !== "0" && webSearchFlag !== "1") {
  problems.push(`${WEB_SEARCH_FLAG_KEY} yalnız 0 ya da 1 olabilir`);
}

for (const key of ["NEXT_PUBLIC_AI_WEB_SEARCH_ENABLED", "EXPO_PUBLIC_AI_WEB_SEARCH_ENABLED"]) {
  if (process.env[key]?.trim()) {
    problems.push(`${key} kullanılmaz; web araması bayrağı yalnız sunucu env'idir: ${WEB_SEARCH_FLAG_KEY}`);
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

// Google Calendar entegrasyonu hiçbir modda zorunlu değil; biri tanımlıysa dördü de tanımlı ve geçerli olmalı.
// Aynı kurallar çalışma anında apps/web/lib/integrations/google-calendar/config.ts içinde uygulanır.
const GOOGLE_CALENDAR_KEYS = [
  "GOOGLE_CALENDAR_CLIENT_ID",
  "GOOGLE_CALENDAR_CLIENT_SECRET",
  "GOOGLE_CALENDAR_REDIRECT_URI",
  "INTEGRATION_TOKEN_KEY",
];
const GOOGLE_CALENDAR_CALLBACK_PATH = "/api/integrations/google-calendar/callback";
const definedCalendarKeys = GOOGLE_CALENDAR_KEYS.filter((key) => process.env[key]?.trim());
const previousTokenKey = process.env.INTEGRATION_TOKEN_KEY_PREVIOUS?.trim();

if (definedCalendarKeys.length > 0 && definedCalendarKeys.length < GOOGLE_CALENDAR_KEYS.length) {
  const missing = GOOGLE_CALENDAR_KEYS.filter((key) => !definedCalendarKeys.includes(key));
  problems.push(`Google Calendar env'i eksik (dördü birlikte tanımlanmalı): ${missing.join(", ")}`);
}

if (previousTokenKey && definedCalendarKeys.length === 0) {
  problems.push("INTEGRATION_TOKEN_KEY_PREVIOUS yalnız Google Calendar env'iyle birlikte tanımlanabilir");
}

for (const key of ["INTEGRATION_TOKEN_KEY", "INTEGRATION_TOKEN_KEY_PREVIOUS"]) {
  const value = process.env[key]?.trim();

  if (value && !isValidIntegrationKey(value)) {
    problems.push(`${key} base64 çözülünce tam 32 bayt olmalıdır`);
  }
}

const calendarRedirectUri = process.env.GOOGLE_CALENDAR_REDIRECT_URI?.trim();

if (calendarRedirectUri) {
  const redirectProblem = describeCalendarRedirectUriProblem(calendarRedirectUri);

  if (redirectProblem) {
    problems.push(`Geçersiz GOOGLE_CALENDAR_REDIRECT_URI: ${redirectProblem}`);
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

function isValidIntegrationKey(value) {
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(value)) {
    return false;
  }

  return Buffer.from(value.replace(/-/g, "+").replace(/_/g, "/"), "base64").length === 32;
}

function describeCalendarRedirectUriProblem(value) {
  let url;

  try {
    url = new URL(value);
  } catch {
    return "URL değil";
  }

  const isLocalhost = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);

  if (url.protocol !== "https:" && !(url.protocol === "http:" && isLocalhost)) {
    return "https olmalı (http yalnız localhost'ta)";
  }

  if (url.search || url.hash || url.username || url.password) {
    return "sorgu, parça ya da kullanıcı bilgisi içeremez";
  }

  if (url.pathname !== GOOGLE_CALENDAR_CALLBACK_PATH) {
    return `yol ${GOOGLE_CALENDAR_CALLBACK_PATH} olmalı`;
  }

  return null;
}
