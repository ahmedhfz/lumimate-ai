import assert from "node:assert/strict";
import test from "node:test";
import { registerRouteHooks } from "./helpers/route-hooks.mjs";

// Girişten sonra hedefe dönüş (lib/auth-redirect.ts): açık yönlendirme koruması, giriş adresi, proxy'nin istek yolu
// başlığı ve OAuth dönüşü (/auth/callback). Supabase sunucu istemcisi sahtedir; ağa gidilmez.
registerRouteHooks({
  "@/lib/supabase/server": "export async function createClient() { return globalThis.__callbackSupabase(); }",
});

const { DEFAULT_AUTH_REDIRECT, REQUEST_PATH_HEADER, getSafeNextPath, loginHref, requestPathOf } = await import(
  "../../lib/auth-redirect.ts"
);
const { GET: callback } = await import("../../app/auth/callback/route.ts");
const { NextRequest } = await import("next/server");
const { proxy } = await import("../../proxy.ts");

test("getSafeNextPath aynı origin'deki uygulama içi yolları olduğu gibi kabul eder", () => {
  for (const path of [
    "/dashboard/today",
    "/dashboard/plan?task=abc&date=2026-11-11",
    "/dashboard/today?add=task&title=S%C3%BCt+al",
    "/dashboard/today?add=task&title=Bak+https%3A%2F%2Fexample.com%2Fa",
    "/dashboard/nutrition?add=meal&method=camera",
    "/dashboard/settings#ai",
  ]) {
    assert.equal(getSafeNextPath(path), path, path);
  }
});

test("getSafeNextPath dış adresleri, protokol göreli ve şüpheli yolları reddeder (open redirect)", () => {
  for (const value of [
    null,
    undefined,
    "",
    "dashboard/today",
    "https://evil.example/dashboard",
    "//evil.example",
    "//evil.example/dashboard/today",
    "/\\evil.example",
    "\\/evil.example",
    "/\t/evil.example",
    "/\n/evil.example",
    "/ /evil.example",
    "/dashboard//today",
    "/dashboard/today?next=https://evil.example",
    "/dashboard/../login",
    "/dashboard/./today",
    "/dashboard/today?title=süt",
    "/dashboard/today?title=a b",
    "javascript:alert(1)",
    "/%2F%2Fevil.example".replace("%2F%2F", "//"),
    `/dashboard/today?title=${"a".repeat(5000)}`,
  ]) {
    assert.equal(getSafeNextPath(value), DEFAULT_AUTH_REDIRECT, String(value).slice(0, 60));
  }
  assert.equal(getSafeNextPath("//evil.example", "/login"), "/login", "yedek değer verilebilir");
  // Kodlu "//" sorguda zararsızdır (yol değil, metin); kabul edilir.
  assert.equal(getSafeNextPath("/dashboard/today?u=%2F%2Fx"), "/dashboard/today?u=%2F%2Fx");
});

test("loginHref varsayılan hedefte düz /login, başka hedefte kodlu ?next= üretir; güvensiz hedefi düşürür", () => {
  assert.equal(loginHref("/dashboard/today"), "/login");
  assert.equal(loginHref(null), "/login");
  assert.equal(loginHref("//evil.example"), "/login");
  const next = "/dashboard/today?add=task&title=S%C3%BCt+al";
  const href = loginHref(next);
  assert.equal(href, `/login?next=${encodeURIComponent(next)}`);
  // Giriş ekranı aynı değeri geri okur.
  assert.equal(getSafeNextPath(new URL(href, "http://localhost").searchParams.get("next")), next);
});

test("requestPathOf sorguyu yeniden kodlar ve Next'in _rsc parametresini çıkarır", () => {
  assert.equal(requestPathOf(new URL("http://localhost/dashboard/today")), "/dashboard/today");
  assert.equal(
    requestPathOf(new URL("http://localhost/dashboard/today?add=task&title=https://x.com/a b&_rsc=1a2b")),
    "/dashboard/today?add=task&title=https%3A%2F%2Fx.com%2Fa+b",
  );
  assert.equal(requestPathOf(new URL("http://localhost/dashboard/plan?_rsc=abc")), "/dashboard/plan");
  // Sonuç güvenli yol denetiminden geçer (sorgudaki "//" kodlanır).
  const path = requestPathOf(new URL("http://localhost/dashboard/today?add=task&title=Bak: https://example.com/ş"));
  assert.equal(getSafeNextPath(path), path);
  // Hedef olamayacak kadar uzun sorgu taşınmaz; yol kalır.
  assert.equal(requestPathOf(new URL(`http://localhost/dashboard/today?title=${"a".repeat(5000)}`)), "/dashboard/today");
});

test("proxy istek yolunu başlıkla iletir; istemcinin gönderdiği aynı adlı başlık ezilir", async () => {
  const saved = [process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY];
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  try {
    const request = new NextRequest("http://localhost/dashboard/nutrition?add=meal&method=camera", {
      headers: { [REQUEST_PATH_HEADER]: "//evil.example" },
    });
    const response = await proxy(request);
    assert.equal(response.headers.get(`x-middleware-request-${REQUEST_PATH_HEADER}`), "/dashboard/nutrition?add=meal&method=camera");
    assert.match(response.headers.get("x-middleware-override-headers") ?? "", new RegExp(REQUEST_PATH_HEADER));
  } finally {
    if (saved[0] !== undefined) process.env.NEXT_PUBLIC_SUPABASE_URL = saved[0];
    if (saved[1] !== undefined) process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = saved[1];
  }
});

test("proxy girişsiz sayfaları (gizlilik politikası) yönlendirmeden geçirir", async () => {
  const saved = [process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY];
  // Çerezsiz istekte oturum aranmaz; adres ağa gidilmeyecek yerel bir uçtur.
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon-key";
  try {
    for (const path of ["/gizlilik", "/login"]) {
      const response = await proxy(new NextRequest(`http://localhost${path}`));
      assert.equal(response.status, 200, path);
      assert.equal(response.headers.get("location"), null, path);
      assert.equal(response.headers.get("x-middleware-next"), "1", path);
    }
  } finally {
    for (const [key, value] of [
      ["NEXT_PUBLIC_SUPABASE_URL", saved[0]],
      ["NEXT_PUBLIC_SUPABASE_ANON_KEY", saved[1]],
    ]) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

function callbackSupabase(error = null) {
  const codes = [];
  globalThis.__callbackSupabase = () => ({
    auth: {
      exchangeCodeForSession: async (code) => {
        codes.push(code);
        return { data: null, error };
      },
    },
  });
  return codes;
}

test("OAuth dönüşü oturumu kurup güvenli hedefe gider", async () => {
  const codes = callbackSupabase();
  const next = "/dashboard/today?add=task&title=S%C3%BCt+al";
  const response = await callback(
    new Request(`https://app.example/auth/callback?code=abc&next=${encodeURIComponent(next)}`),
  );
  assert.deepEqual(codes, ["abc"]);
  assert.equal(response.status, 307);
  assert.equal(response.headers.get("location"), `https://app.example${next}`);
});

test("OAuth dönüşü dış hedefi yok sayar, hata ve kodsuz dönüşte hedefi giriş ekranına taşır", async () => {
  callbackSupabase();
  const evil = await callback(new Request("https://app.example/auth/callback?code=abc&next=%2F%2Fevil.example"));
  assert.equal(evil.headers.get("location"), "https://app.example/dashboard/today");

  const next = "/dashboard/nutrition?add=meal";
  const withoutCode = await callback(new Request(`https://app.example/auth/callback?next=${encodeURIComponent(next)}`));
  assert.equal(withoutCode.headers.get("location"), `https://app.example/login?next=${encodeURIComponent(next)}`);

  callbackSupabase({ message: "invalid grant" });
  const failed = await callback(new Request(`https://app.example/auth/callback?code=bad&next=${encodeURIComponent(next)}`));
  assert.equal(failed.headers.get("location"), `https://app.example/login?next=${encodeURIComponent(next)}`);

  const plain = await callback(new Request("https://app.example/auth/callback?code=bad"));
  assert.equal(plain.headers.get("location"), "https://app.example/login");
});
