import assert from "node:assert/strict";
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
