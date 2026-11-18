import type { Breadcrumb, Event } from "@sentry/nextjs";

const FILTERED = "[Filtered]";
const MAX_DEPTH = 8;
// Bellek belgesi sohbet bağlamında `USER_MEMORY:` ile, revizyon girdisinde `MEMORY_DOCUMENT` / `USER_MESSAGES` ile gider
// (`lib/ai/memory/`); bu etiketlerden birini taşıyan metin bellek ya da ham kullanıcı mesajı içerir.
const HIGH_RISK_TEXT_PATTERN =
  /(CURRENT_USER_CONTEXT|USER_MEMORY_CONTEXT|USER_MEMORY:|MEMORY_DOCUMENT|USER_MESSAGES|LATEST_USER_MESSAGE|raw[ _-]?prompt|raw[ _-]?user[ _-]?message|memory[ _-]?content|userContext|buildUserAIContextMessage|buildUserMemoryContextMessage|recovery[ _-]?code)/i;
// Son seçenek: kişisel API anahtarı ("lm_" + base64url; docs/PERSONAL_API.md) ya da takvim adresinin belirteci ("lmc_"
// + base64url; adres yolunda durur, docs/CALENDAR_FEED.md) metnin herhangi bir yerinde geçerse.
const CREDENTIAL_TEXT_PATTERN =
  /(api\s*key|x-api-key|anthropic_api_key|sentry_auth_token|authorization|bearer|cookie|set-cookie|token|password|passphrase|secret|private\s*key|service\s*role|jwt|şifre|sifre|parola|\blmc?_[A-Za-z0-9_-]{20,})/i;
const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
// OAuth dönüşündeki tek kullanımlık yetki kodu ve state (Google Takvim bağlama): metnin ortasındaki bir URL'de ya da
// ayrı bir sorgu alanında (ör. span verisindeki `url.query`: "?code=…&state=…") geçebilir. Yalnız sorgu bağlamında
// eşleşir ("error code=23505" gibi düz metne dokunmaz).
const OAUTH_QUERY_PARAM_PATTERN = /(^|[?&#;])(code|state|code_verifier|code_challenge)=[^&#\s]*/gi;
// WhatsApp bağlantısı (asistanın taslak kartı, `lib/ai/tools/client-link.ts`): alıcı numarası yolda, mesaj metni sorguda
// durur. URL tek başına da metnin ortasında da geçse yol ve sorgu gizlenir (yalnız sorguyu atan URL temizliği numarayı
// bırakırdı).
const WHATSAPP_LINK_PATTERN = /((?:https?:\/\/)?(?:wa\.me|(?:api|web)\.whatsapp\.com))\/[^\s"'<>]*/gi;
const WHATSAPP_SCHEME_PATTERN = /\bwhatsapp:\/\/[^\s"'<>]*/gi;

const SENSITIVE_KEY_PATTERN =
  /^(authorization|cookie|cookies|set-cookie|password|passphrase|secret|token|(x-)?api[_-]?key|anthropic[_-]api[_-]key|private[_-]?key|service[_-]?role|jwt|prompt|raw[_-]?(prompt|context)|user[_-]?message|recovery[_-]?(code|token)|email|e-mail)$/i;

const REQUEST_PAYLOAD_KEYS = new Set(["data", "body", "formData", "query_string", "cookies", "headers"]);

export function sanitizeSentryEvent<TEvent extends Event>(event: TEvent): TEvent | null {
  const sanitizedEvent = sanitizeValue(event) as TEvent;

  delete sanitizedEvent.user;

  if (sanitizedEvent.request) {
    // Request payload ve header'lar prompt/user message/secret taşıyabileceği için Sentry'ye gönderilmez.
    sanitizedEvent.request = {
      method: sanitizedEvent.request.method,
      url: sanitizedEvent.request.url
        ? stripUrlQueryAndHash(sanitizedEvent.request.url)
        : undefined,
    };
  }

  return sanitizedEvent;
}

export function sanitizeSentryBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb | null {
  return sanitizeValue(breadcrumb) as Breadcrumb;
}

function sanitizeValue(value: unknown, depth = 0, parentKey = ""): unknown {
  if (depth > MAX_DEPTH) {
    return FILTERED;
  }

  if (typeof value === "string") {
    return sanitizeString(value, parentKey);
  }

  if (typeof value !== "object" || value === null) {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, depth + 1, parentKey));
  }

  const record = value as Record<string, unknown>;
  const sanitizedRecord: Record<string, unknown> = {};

  for (const [key, item] of Object.entries(record)) {
    if (shouldFilterKey(key, parentKey)) {
      sanitizedRecord[key] = FILTERED;
      continue;
    }

    sanitizedRecord[key] = sanitizeValue(item, depth + 1, key);
  }

  return sanitizedRecord;
}

function shouldFilterKey(key: string, parentKey: string) {
  if (SENSITIVE_KEY_PATTERN.test(key)) {
    return true;
  }

  return parentKey === "request" && REQUEST_PAYLOAD_KEYS.has(key);
}

function sanitizeString(value: string | undefined, key = "") {
  if (!value) {
    return value;
  }

  const withoutUrlMetadata = (isUrlKey(key) || looksLikeUrl(value)
    ? stripUrlQueryAndHash(value)
    : value
  )
    .replace(OAUTH_QUERY_PARAM_PATTERN, `$1$2=${FILTERED}`)
    .replace(WHATSAPP_LINK_PATTERN, `$1/${FILTERED}`)
    .replace(WHATSAPP_SCHEME_PATTERN, `whatsapp://${FILTERED}`);

  if (
    HIGH_RISK_TEXT_PATTERN.test(withoutUrlMetadata) ||
    CREDENTIAL_TEXT_PATTERN.test(withoutUrlMetadata)
  ) {
    return FILTERED;
  }

  return withoutUrlMetadata.replace(EMAIL_PATTERN, FILTERED);
}

function isUrlKey(key: string) {
  return /(^|[_-])(url|uri|href)$|^(url|uri|href)$/i.test(key);
}

function looksLikeUrl(value: string) {
  return /^(https?:\/\/|\/)[^\s]+[?#]/i.test(value);
}

function stripUrlQueryAndHash(value: string) {
  try {
    if (value.startsWith("/")) {
      return value.split(/[?#]/, 1)[0];
    }

    const url = new URL(value);
    return `${url.origin}${url.pathname}`;
  } catch {
    return value.replace(/[?#].*$/, "");
  }
}
