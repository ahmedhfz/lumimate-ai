import assert from "node:assert/strict";
import test from "node:test";

import { buildSecurityHeaders } from "../../lib/security/headers.ts";

test("preview CSP report-only, production CSP enforce edilir", () => {
  const previewHeaders = buildSecurityHeaders("preview");
  const productionHeaders = buildSecurityHeaders("production");

  assert.ok(previewHeaders.some((header) => header.key === "Content-Security-Policy-Report-Only"));
  assert.ok(!previewHeaders.some((header) => header.key === "Content-Security-Policy"));
  assert.ok(productionHeaders.some((header) => header.key === "Content-Security-Policy"));
  assert.ok(!productionHeaders.some((header) => header.key === "Content-Security-Policy-Report-Only"));
});

test("zorunlu güvenlik header'ları ve gerçek bağlantı origin'leri korunur", () => {
  const headers = buildSecurityHeaders("production");
  const byName = new Map(headers.map((header) => [header.key, header.value]));
  const csp = byName.get("Content-Security-Policy");

  assert.equal(byName.get("X-Content-Type-Options"), "nosniff");
  assert.equal(byName.get("Referrer-Policy"), "strict-origin-when-cross-origin");
  assert.equal(byName.get("X-Frame-Options"), "DENY");
  assert.match(byName.get("Permissions-Policy"), /camera=\(\)/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /https:\/\/\*\.supabase\.co/);
  assert.match(csp, /wss:\/\/\*\.supabase\.co/);
  assert.match(csp, /ingest\.sentry\.io/);
});
