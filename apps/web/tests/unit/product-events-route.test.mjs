import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// Route'u gerçek haliyle çalıştırmak için Next'in çözdüğü iki modül yönlendirilir: Supabase sunucu istemcisi sahteyle
// değişir (ağa ve veritabanına gidilmez), "next/server" ise Node ESM'in istediği uzantılı yola çevrilir. Diğer "@/..."
// yolları (ör. oturum yardımcısı, köken denetimi) gerçek .ts dosyasına çözülür.
const supabaseStub = `data:text/javascript,${encodeURIComponent(
  "export async function createClient() { return globalThis.__productEventsSupabase(); }",
)}`;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/lib/supabase/server") return { url: supabaseStub, shortCircuit: true };
    if (specifier === "next/server") return nextResolve("next/server.js", context);
    if (specifier.startsWith("@/")) return nextResolve(new URL(`../../${specifier.slice(2)}.ts`, import.meta.url).href, context);
    return nextResolve(specifier, context);
  },
});

const { POST } = await import("../../app/api/product-events/route.ts");

function fakeSupabase() {
  const calls = [];
  globalThis.__productEventsSupabase = () => {
    calls.push({ kind: "client" });
    return {
      auth: { getClaims: async () => ({ data: { claims: { sub: "user-1" } }, error: null }) },
      rpc: async (name, args) => {
        calls.push({ kind: "rpc", name, args });
        return { data: "event-1", error: null };
      },
    };
  };
  return calls;
}

/** Uygulamanın kendi kökeni (tarayıcı fetch'i POST'ta Origin gönderir); `origin: null` başlığı hiç göndermez. */
const ORIGIN = "http://localhost";

function post(body, { origin = ORIGIN } = {}) {
  return POST(
    new Request("http://localhost/api/product-events", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(origin ? { Origin: origin } : {}) },
      body: JSON.stringify(body),
    }),
  );
}

test("köken doğrulanamazsa 403 (başka site, Origin yok, 'null'); RPC'ye gidilmez", async () => {
  for (const origin of ["https://evil.example", "http://localhost:3000", null, "null"]) {
    const calls = fakeSupabase();
    const response = await post({ eventType: "first_task_cta_clicked", metadata: {} }, { origin });

    assert.equal(response.status, 403, String(origin));
    assert.deepEqual(await response.json(), { error: "İstek kaynağı doğrulanamadı." }, String(origin));
    assert.equal(calls.some((call) => call.kind === "rpc"), false, String(origin));
  }
});

test("tanışma tamamlandı olayı kabul edilir ve yalnız atlama bayraklarıyla RPC'ye gider", async () => {
  const calls = fakeSupabase();
  const response = await post({
    eventType: "onboarding_completed",
    metadata: { flow: "welcome", skipped_sex: false, skipped_birth_date: true },
  });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  assert.deepEqual(calls.find((call) => call.kind === "rpc"), {
    kind: "rpc",
    name: "track_product_event",
    args: {
      p_event_type: "onboarding_completed",
      p_metadata: { flow: "welcome", skipped_sex: false, skipped_birth_date: true },
      p_source_platform: "web",
    },
  });
});

test("web istemcisinin gönderdiği bütün olay türleri kabul edilir", async () => {
  for (const eventType of [
    "onboarding_completed",
    "onboarding_draft_submitted",
    "first_task_cta_shown",
    "first_task_cta_clicked",
    "first_task_cta_dismissed",
  ]) {
    fakeSupabase();
    const response = await post({ eventType, metadata: {} });
    assert.equal(response.status, 200, eventType);
  }
});

test("bilinmeyen olay türü oturuma ve RPC'ye gitmeden reddedilir", async () => {
  const calls = fakeSupabase();
  const response = await post({ eventType: "bilinmeyen_olay", metadata: {} });
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: "Event tipi geçersiz." });
  assert.equal(calls.length, 0);
});
