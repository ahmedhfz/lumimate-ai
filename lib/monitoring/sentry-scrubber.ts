import type { Breadcrumb, Event } from "@sentry/nextjs";

const FILTERED = "[Filtered]";
const MAX_DEPTH = 6;
const HIGH_RISK_MARKERS = [
  "CURRENT_USER_CONTEXT",
  "USER_MEMORY_CONTEXT",
  "LATEST_USER_MESSAGE",
  "raw prompt",
  "raw user message",
  "memory content",
  "userContext",
  "buildUserAIContextMessage",
  "buildUserMemoryContextMessage",
];

const SENSITIVE_TEXT_PATTERN =
  /(api\s*key|x-goog-api-key|gemini_api_key|sentry_auth_token|authorization|bearer|token|password|passphrase|secret|private\s*key|service\s*role|jwt|şifre|sifre|parola)/gi;

const SENSITIVE_KEY_PATTERN =
  /^(authorization|cookie|cookies|set-cookie|password|passphrase|secret|token|api[_-]?key|private[_-]?key|service[_-]?role|jwt)$/i;

const REQUEST_PAYLOAD_KEYS = new Set(["data", "body", "formData", "query_string", "cookies", "headers"]);

export function sanitizeSentryEvent<TEvent extends Event>(event: TEvent): TEvent | null {
  if (containsHighRiskMarker(event)) {
    return null;
  }

  const sanitizedEvent = sanitizeValue(event) as TEvent;

  delete sanitizedEvent.user;

  if (sanitizedEvent.request) {
    // Request payload ve header'lar prompt/user message/secret taşıyabileceği için Sentry'ye gönderilmez.
    sanitizedEvent.request = {
      method: sanitizedEvent.request.method,
      url: sanitizeString(sanitizedEvent.request.url),
    };
  }

  return sanitizedEvent;
}

export function sanitizeSentryBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb | null {
  if (containsHighRiskMarker(breadcrumb)) {
    return null;
  }

  return sanitizeValue(breadcrumb) as Breadcrumb;
}

function sanitizeValue(value: unknown, depth = 0, parentKey = ""): unknown {
  if (depth > MAX_DEPTH) {
    return FILTERED;
  }

  if (typeof value === "string") {
    return sanitizeString(value);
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

function sanitizeString(value: string | undefined) {
  if (!value) {
    return value;
  }

  return value.replace(SENSITIVE_TEXT_PATTERN, FILTERED);
}

function containsHighRiskMarker(value: unknown) {
  const serializedValue = safeSerialize(value);
  return HIGH_RISK_MARKERS.some((marker) => serializedValue.includes(marker));
}

function safeSerialize(value: unknown) {
  try {
    return JSON.stringify(value) ?? "";
  } catch {
    return "";
  }
}
