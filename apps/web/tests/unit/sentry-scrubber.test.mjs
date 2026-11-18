import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  sanitizeSentryBreadcrumb,
  sanitizeSentryEvent,
} from "../../lib/monitoring/sentry-scrubber.ts";

const sentinels = [
  "CURRENT_USER_CONTEXT",
  "LATEST_USER_MESSAGE",
  "secret-token-value",
  "session-cookie-value",
  "RECOVERY-1234-CODE",
  "user@example.com",
  "ham kullanıcı mesajı",
];

test("request, error, breadcrumb, span ve trace fixture'ı hassas veriyi tamamen temizler", () => {
  const event = {
    user: { id: "user-id", email: "user@example.com" },
    request: {
      method: "POST",
      url: "https://lumimateai.com/api/ai/chat?email=user@example.com#raw",
      headers: { Authorization: "Bearer secret-token-value" },
      data: { prompt: "CURRENT_USER_CONTEXT" },
    },
    exception: {
      values: [
        {
          type: "ProviderError",
          value: "raw user message: ham kullanıcı mesajı",
        },
      ],
    },
    breadcrumbs: [
      {
        category: "fetch",
        data: {
          url: "https://rvxruspxuqgcdtsqfigh.supabase.co/rest/v1/tasks?user_id=secret#row",
          headers: {
            Authorization: "Bearer secret-token-value",
            Cookie: "session=session-cookie-value",
            "Set-Cookie": "session=session-cookie-value",
          },
        },
      },
    ],
    spans: [
      {
        description: "recovery code RECOVERY-1234-CODE",
        data: { user_message: "ham kullanıcı mesajı" },
      },
    ],
    contexts: {
      trace: {
        data: {
          href: "https://lumimateai.com/dashboard/today?token=secret-token-value#panel",
          email: "user@example.com",
        },
      },
    },
  };

  const sanitized = sanitizeSentryEvent(event);
  const serialized = JSON.stringify(sanitized);

  assert.ok(sanitized);
  assert.equal(sanitized.request.url, "https://lumimateai.com/api/ai/chat");
  assert.equal("user" in sanitized, false);

  for (const sentinel of sentinels) {
    assert.equal(serialized.includes(sentinel), false, `Sızıntı bulundu: ${sentinel}`);
  }

  assert.equal(serialized.includes("?"), false);
  assert.equal(serialized.includes("#"), false);
});

test("Anthropic x-api-key header'ı ve ANTHROPIC_API_KEY anmaları redakte edilir", () => {
  const breadcrumb = sanitizeSentryBreadcrumb({
    category: "fetch",
    data: {
      url: "https://api.anthropic.com/v1/messages?beta=true",
      headers: { "x-api-key": "sk-ant-test-value", "X-Api-Key": "sk-ant-test-value" },
      anthropic_api_key: "sk-ant-test-value",
      message: "invalid x-api-key",
      hint: "ANTHROPIC_API_KEY is not configured.",
    },
  });

  assert.deepEqual(breadcrumb?.data, {
    url: "https://api.anthropic.com/v1/messages",
    headers: { "x-api-key": "[Filtered]", "X-Api-Key": "[Filtered]" },
    anthropic_api_key: "[Filtered]",
    message: "[Filtered]",
    hint: "[Filtered]",
  });
  assert.equal(JSON.stringify(breadcrumb).includes("sk-ant-test-value"), false);
});

test("breadcrumb tek başına da header ve URL metadata'sını temizler", () => {
  const breadcrumb = sanitizeSentryBreadcrumb({
    category: "http",
    data: {
      url: "/dashboard/today?email=user@example.com#section",
      Authorization: "Bearer secret-token-value",
      message: "İletişim user@example.com",
    },
  });

  assert.deepEqual(breadcrumb?.data, {
    url: "/dashboard/today",
    Authorization: "[Filtered]",
    message: "İletişim [Filtered]",
  });
});

test("Google Takvim OAuth dönüşündeki code ve state değerleri hiçbir alanda Sentry'ye gitmez", () => {
  const code = "4/0AeanS-oauth-code-value";
  const state = "oauth-state-value-123";
  const callback = `https://app.lumimateai.com/api/integrations/google-calendar/callback?code=${code}&state=${state}&scope=openid`;
  const event = sanitizeSentryEvent({
    request: { method: "GET", url: callback, query_string: `code=${code}&state=${state}` },
    transaction: "GET /api/integrations/google-calendar/callback",
    exception: { values: [{ type: "TypeError", value: `fetch failed for ${callback}` }] },
    spans: [
      {
        description: "GET /api/integrations/google-calendar/callback",
        data: {
          "url.query": `?code=${code}&state=${state}`,
          "http.target": `/api/integrations/google-calendar/callback?code=${code}&state=${state}`,
          "url.full": callback,
        },
      },
    ],
    breadcrumbs: [{ category: "navigation", message: `to ${callback}`, data: { from: `/x#state=${state}` } }],
    extra: { error: { code: "23505" }, note: "error code=23505" },
  });
  const serialized = JSON.stringify(event);

  assert.equal(serialized.includes(code), false, "yetki kodu sızdı");
  assert.equal(serialized.includes(state), false, "state sızdı");
  assert.equal(event.request.url, "https://app.lumimateai.com/api/integrations/google-calendar/callback");
  assert.equal(event.spans[0].data["url.query"], "?code=[Filtered]&state=[Filtered]");
  // Düz metindeki ve anahtar olarak "code" (ör. Postgres hata kodu) korunur.
  assert.deepEqual(event.extra, { error: { code: "23505" }, note: "error code=23505" });
});

test("WhatsApp taslak bağlantısının alıcı numarası ve metni hiçbir alanda Sentry'ye gitmez", () => {
  const phone = "905321234567";
  const text = "Merhaba%20Ahmet%2C%20yar%C4%B1n%20geliyorum";
  const link = `https://wa.me/${phone}?text=${text}`;
  const event = sanitizeSentryEvent({
    exception: { values: [{ type: "TypeError", value: `open failed for ${link} (popup)` }] },
    breadcrumbs: [
      { category: "navigation", data: { from: "/dashboard/companion", to: link } },
      { category: "ui.click", message: `a.lm-btn[href="${link}"]` },
      { category: "console", message: `api.whatsapp.com/send/?phone=${phone}&text=${text}` },
      { category: "console", message: `whatsapp://send?phone=${phone}&text=${text}` },
    ],
    extra: { href: link, picker: `https://wa.me/?text=${text}` },
  });
  const serialized = JSON.stringify(event);

  assert.equal(serialized.includes(phone), false, "numara sızdı");
  assert.equal(serialized.includes("Merhaba"), false, "metin sızdı");
  assert.equal(event.exception.values[0].value, "open failed for https://wa.me/[Filtered] (popup)");
  assert.equal(event.breadcrumbs[0].data.to, "https://wa.me/[Filtered]");
  assert.equal(event.extra.picker, "https://wa.me/[Filtered]");
  // Uygulamanın kendi adresleri etkilenmez.
  assert.equal(event.breadcrumbs[0].data.from, "/dashboard/companion");
});

test("kişisel API anahtarı (lm_…) hangi alanda geçerse geçsin Sentry'ye gitmez", () => {
  const key = `lm_${"Ab3_-x".repeat(7)}Q`;
  const event = sanitizeSentryEvent({
    request: { method: "POST", url: "https://app.lumimateai.com/api/v1/water", headers: { authorization: `Bearer ${key}` } },
    exception: { values: [{ type: "Error", value: `unexpected value ${key}` }] },
    breadcrumbs: [{ category: "console", message: `key=${key}` }],
    extra: { note: "api/v1 rpc_failed 54000", raw: key },
  });
  const serialized = JSON.stringify(event);

  assert.equal(serialized.includes(key), false, "anahtar sızdı");
  assert.equal(serialized.includes(key.slice(3)), false, "anahtarın gizli kısmı sızdı");
  assert.equal(event.extra.note, "api/v1 rpc_failed 54000");
});

test("bellek belgesi ve revizyon girdisi (USER_MEMORY:, MEMORY_DOCUMENT, USER_MESSAGES) Sentry'ye gitmez", () => {
  const event = sanitizeSentryEvent({
    exception: { values: [{ type: "Error", value: "USER_MEMORY:\n## Sağlık\n- Laktoz intoleransı var." }] },
    breadcrumbs: [{ category: "console", message: 'MEMORY_DOCUMENT:\nL1 [Sağlık] Laktoz intoleransı var.\nUSER_MESSAGES:\n["ham mesaj"]' }],
    extra: { note: "[ai-memory] revision.provider_error 529" },
  });
  const serialized = JSON.stringify(event);

  assert.equal(serialized.includes("Laktoz"), false, "bellek içeriği sızdı");
  assert.equal(serialized.includes("ham mesaj"), false, "kullanıcı mesajı sızdı");
  assert.equal(event.extra.note, "[ai-memory] revision.provider_error 529");
});

test("takvim adresinin belirteci (lmc_…) yolda, span'de ve işlem adında Sentry'ye gitmez", () => {
  const token = `lmc_${"Zx9-_q".repeat(7)}W`;
  const path = `/api/v1/calendar/${token}.ics`;
  const event = sanitizeSentryEvent({
    transaction: `GET ${path}`,
    request: { method: "GET", url: `https://app.lumimateai.com${path}` },
    contexts: { trace: { data: { "url.full": `https://app.lumimateai.com${path}`, "http.target": path, "url.path": path } } },
    spans: [{ description: `GET ${path}`, data: { "http.route": "/api/v1/calendar/[feed]" } }],
    breadcrumbs: [{ category: "fetch", data: { url: path } }],
    extra: { note: "[api/v1/calendar] rpc_failed 54000" },
  });
  const serialized = JSON.stringify(event);

  assert.equal(serialized.includes(token), false, "belirteç sızdı");
  assert.equal(serialized.includes(token.slice(4)), false, "belirtecin gizli kısmı sızdı");
  assert.equal(event.spans[0].data["http.route"], "/api/v1/calendar/[feed]");
  assert.equal(event.extra.note, "[api/v1/calendar] rpc_failed 54000");
});

test("üç Sentry.init de transaction event'lerini temizler ve URL query toplamaz", () => {
  for (const file of ["instrumentation-client.ts", "sentry.server.config.ts", "sentry.edge.config.ts"]) {
    const source = readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");

    assert.match(source, /beforeSend:\s*sanitizeSentryEvent/, `${file} beforeSend`);
    assert.match(source, /beforeSendTransaction:\s*sanitizeSentryEvent/, `${file} beforeSendTransaction`);
    assert.match(source, /dataCollection:\s*\{\s*urlQueryParams:\s*false\s*\}/, `${file} urlQueryParams`);
  }
});
