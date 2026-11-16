import assert from "node:assert/strict";
import test from "node:test";
import { SUPABASE_SERVER_STUB, fakeSupabase, registerRouteHooks } from "./helpers/route-hooks.mjs";

// PATCH /api/user-preferences gerçek haliyle çalışır; Supabase sahtedir. Çerezli oturumla yazar: aynı köken ister
// (lib/security/same-origin.ts). Sıra: gövde (400) → oturum (401) → köken (403) → RPC.
registerRouteHooks({ "@/lib/supabase/server": SUPABASE_SERVER_STUB });

const route = await import("../../app/api/user-preferences/route.ts");
const {
  aiToneOptions,
  mainStruggleOptions,
  motivationDriverOptions,
  planningStyleOptions,
  proactivityLevelOptions,
  supportStyleOptions,
} = await import("@lumimate/shared");

const USER = { id: "user-1" };
const ORIGIN = "http://localhost";
const PREFERENCES = {
  aiTone: aiToneOptions[0],
  supportStyle: supportStyleOptions[0],
  planningStyle: planningStyleOptions[0],
  motivationDriver: motivationDriverOptions[0],
  proactivityLevel: proactivityLevelOptions[0],
  mainStruggle: mainStruggleOptions[0],
};

/** `origin: null` Origin başlığı göndermez. */
function patch(body, { origin = ORIGIN } = {}) {
  return route.PATCH(
    new Request("http://localhost/api/user-preferences", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...(origin ? { Origin: origin } : {}) },
      body: JSON.stringify(body),
    }),
  );
}

const rpcCalls = (calls) => calls.filter((call) => call.kind === "rpc");

test("user-preferences PATCH: köken doğrulanamazsa 403 (başka site, Origin yok, 'null'); RPC'ye gidilmez", async () => {
  for (const origin of ["https://evil.example", "http://localhost:3000", null, "null"]) {
    const calls = fakeSupabase({ user: USER });
    const response = await patch({ preferences: PREFERENCES }, { origin });

    assert.equal(response.status, 403, String(origin));
    assert.deepEqual(await response.json(), { error: "İstek kaynağı doğrulanamadı." }, String(origin));
    assert.equal(response.headers.get("cache-control"), "no-store", String(origin));
    assert.deepEqual(calls, [], String(origin));
  }

  // Oturum denetimi önce gelir: oturumsuz başka site isteği 401 alır.
  fakeSupabase({ user: null });
  assert.equal((await patch({ preferences: PREFERENCES }, { origin: "https://evil.example" })).status, 401);
});

test("user-preferences PATCH: aynı kökenden eski davranış (RPC web kaynağıyla çağrılır, tercih geri döner)", async () => {
  const calls = fakeSupabase({ user: USER });
  const response = await patch({ preferences: PREFERENCES });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { preferences: PREFERENCES });
  assert.deepEqual(rpcCalls(calls), [
    {
      kind: "rpc",
      name: "update_user_preferences",
      args: {
        p_ai_tone: PREFERENCES.aiTone,
        p_support_style: PREFERENCES.supportStyle,
        p_planning_style: PREFERENCES.planningStyle,
        p_motivation_driver: PREFERENCES.motivationDriver,
        p_proactivity_level: PREFERENCES.proactivityLevel,
        p_main_struggle: PREFERENCES.mainStruggle,
        p_source_platform: "web",
      },
    },
  ]);
});

test("user-preferences PATCH: geçersiz gövde oturuma bakmadan 400, oturum yoksa 401", async () => {
  let calls = fakeSupabase({ user: USER });
  let response = await patch({ preferences: { ...PREFERENCES, aiTone: "bilinmeyen" } });
  assert.equal(response.status, 400);
  assert.deepEqual(rpcCalls(calls), []);

  calls = fakeSupabase({ user: null });
  response = await patch({ preferences: PREFERENCES });
  assert.equal(response.status, 401);
  assert.deepEqual(rpcCalls(calls), []);
});
