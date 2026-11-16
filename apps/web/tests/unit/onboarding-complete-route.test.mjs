import assert from "node:assert/strict";
import test from "node:test";
import { SUPABASE_SERVER_STUB, fakeSupabase, registerRouteHooks } from "./helpers/route-hooks.mjs";

// POST /api/onboarding/complete gerçek haliyle çalışır; Supabase sahtedir. Çerezli oturumla yazar: aynı köken ister
// (lib/security/same-origin.ts). Sıra: taslak (400/410) → oturum (401) → köken (403) → RPC.
registerRouteHooks({ "@/lib/supabase/server": SUPABASE_SERVER_STUB });

const route = await import("../../app/api/onboarding/complete/route.ts");
const {
  aiToneOptions,
  createOnboardingDraft,
  mainStruggleOptions,
  motivationDriverOptions,
  planningStyleOptions,
  proactivityLevelOptions,
  supportStyleOptions,
} = await import("@lumimate/shared");

const USER = { id: "user-1" };
const ORIGIN = "http://localhost";
const DRAFT = createOnboardingDraft({
  draftId: "22222222-2222-4222-8222-222222222222",
  answers: {
    aiTone: aiToneOptions[0],
    supportStyle: supportStyleOptions[0],
    planningStyle: planningStyleOptions[0],
    motivationDriver: motivationDriverOptions[0],
    proactivityLevel: proactivityLevelOptions[0],
    mainStruggle: mainStruggleOptions[0],
  },
});

/** `origin: null` Origin başlığı göndermez. */
function post(body, { origin = ORIGIN } = {}) {
  return route.POST(
    new Request("http://localhost/api/onboarding/complete", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(origin ? { Origin: origin } : {}) },
      body: JSON.stringify(body),
    }),
  );
}

const rpcCalls = (calls) => calls.filter((call) => call.kind === "rpc");

test("onboarding/complete: köken doğrulanamazsa 403 (başka site, Origin yok, 'null'); RPC'ye gidilmez", async () => {
  for (const origin of ["https://evil.example", "http://localhost:3000", null, "null"]) {
    const calls = fakeSupabase({ user: USER, rpc: { complete_onboarding: () => ({ data: { ok: true }, error: null }) } });
    const response = await post({ draft: DRAFT }, { origin });

    assert.equal(response.status, 403, String(origin));
    assert.deepEqual(await response.json(), { error: "İstek kaynağı doğrulanamadı." }, String(origin));
    assert.equal(response.headers.get("cache-control"), "no-store", String(origin));
    assert.deepEqual(calls, [], String(origin));
  }

  // Oturum denetimi önce gelir: oturumsuz başka site isteği 401 alır.
  fakeSupabase({ user: null });
  assert.equal((await post({ draft: DRAFT }, { origin: "https://evil.example" })).status, 401);
});

test("onboarding/complete: aynı kökenden eski davranış (taslak RPC'ye aynen gider, sonuç döner)", async () => {
  const calls = fakeSupabase({ user: USER, rpc: { complete_onboarding: () => ({ data: { ok: true }, error: null }) } });
  const response = await post({ draft: DRAFT });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { result: { ok: true } });
  assert.deepEqual(rpcCalls(calls), [
    {
      kind: "rpc",
      name: "complete_onboarding",
      args: {
        p_draft_id: DRAFT.draftId,
        p_schema_version: DRAFT.schemaVersion,
        p_answers: DRAFT.answers,
        p_preview: DRAFT.preview,
        p_source_platform: "web",
        p_draft_created_at: DRAFT.createdAt,
        p_draft_expires_at: DRAFT.expiresAt,
      },
    },
  ]);
});

test("onboarding/complete: geçersiz taslak 400, süresi dolmuş 410, oturum yoksa 401; RPC'ye gidilmez", async () => {
  let calls = fakeSupabase({ user: USER });
  let response = await post({ draft: { ...DRAFT, sourcePlatform: "mobile" } });
  assert.equal(response.status, 400);
  assert.deepEqual(rpcCalls(calls), []);

  calls = fakeSupabase({ user: USER });
  response = await post({ draft: { ...DRAFT, expiresAt: new Date(Date.now() - 1000).toISOString() } });
  assert.equal(response.status, 410);
  assert.deepEqual(rpcCalls(calls), []);

  calls = fakeSupabase({ user: null });
  response = await post({ draft: DRAFT });
  assert.equal(response.status, 401);
  assert.deepEqual(rpcCalls(calls), []);
});
