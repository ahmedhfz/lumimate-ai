import assert from "node:assert/strict";
import test from "node:test";
import { registerRouteHooks } from "./helpers/route-hooks.mjs";

// Çerezli oturumla durum değiştiren route'ların CSRF denetimi (lib/security/same-origin.ts).
registerRouteHooks();

const { isSameOriginRequest } = await import("../../lib/security/same-origin.ts");

function request(url, headers = {}) {
  return new Request(url, { method: "POST", headers });
}

test("köken isteğin URL kökeniyle aynıysa kabul edilir", () => {
  assert.equal(
    isSameOriginRequest(request("https://app.lumimateai.com/api/ai/chat", { origin: "https://app.lumimateai.com" })),
    true,
  );
});

test("Origin yoksa ya da null ise reddedilir", () => {
  assert.equal(isSameOriginRequest(request("https://app.lumimateai.com/api/ai/chat")), false);
  assert.equal(isSameOriginRequest(request("https://app.lumimateai.com/api/ai/chat", { origin: "null" })), false);
});

test("başka sitenin kökeni reddedilir; Host başlığı uygulamanınki olsa da", () => {
  assert.equal(
    isSameOriginRequest(
      request("https://app.lumimateai.com/api/ai/chat", {
        origin: "https://evil.example",
        host: "app.lumimateai.com",
      }),
    ),
    false,
  );
});

test("kendi sunucumuzda URL localhost görünse de Origin, Host başlığıyla eşleşiyorsa kabul edilir", () => {
  // next dev / next start: request.url hep http://localhost:<port>; siteye yerel ağ IP'siyle girilmiş.
  assert.equal(
    isSameOriginRequest(
      request("http://localhost:3000/api/ai/chat", {
        origin: "http://192.168.1.20:3000",
        host: "192.168.1.20:3000",
      }),
    ),
    true,
  );
  // Port farklıysa aynı köken değildir.
  assert.equal(
    isSameOriginRequest(
      request("http://localhost:3000/api/ai/chat", {
        origin: "http://192.168.1.20:4000",
        host: "192.168.1.20:3000",
      }),
    ),
    false,
  );
});

test("vekil arkasında X-Forwarded-Host kullanılır", () => {
  assert.equal(
    isSameOriginRequest(
      request("http://localhost:3000/api/ai/chat", {
        origin: "https://app.lumimateai.com",
        host: "internal:3000",
        "x-forwarded-host": "app.lumimateai.com",
      }),
    ),
    true,
  );
});

test("izin listesindeki köken kabul edilir; bozuk Origin reddedilir", () => {
  assert.equal(
    isSameOriginRequest(request("http://localhost:3000/x", { origin: "https://app.lumimateai.com" }), [
      "https://app.lumimateai.com",
    ]),
    true,
  );
  assert.equal(isSameOriginRequest(request("http://localhost:3000/x", { origin: "not a url" })), false);
});
