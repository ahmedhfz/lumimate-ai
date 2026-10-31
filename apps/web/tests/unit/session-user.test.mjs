import assert from "node:assert/strict";
import test from "node:test";

import { getSessionUser } from "../../lib/supabase/session-user.ts";

function client(result) {
  const calls = [];
  return {
    calls,
    auth: {
      getClaims: async () => {
        calls.push("getClaims");
        return result;
      },
      getUser: async () => {
        calls.push("getUser");
        throw new Error("getUser her istekte Auth sunucusuna gider; kullanılmamalı");
      },
    },
  };
}

test("getSessionUser kimliği yerelde doğrulanan JWT'nin sub alanından alır, Auth'a tur atmaz", async () => {
  const supabase = client({ data: { claims: { sub: "user-1", role: "authenticated" } }, error: null });

  assert.deepEqual(await getSessionUser(supabase), { user: { id: "user-1" }, error: null });
  assert.deepEqual(supabase.calls, ["getClaims"]);
});

test("getSessionUser oturum yoksa, sub boşsa ya da doğrulama hatasında kullanıcı döndürmez", async () => {
  assert.deepEqual(await getSessionUser(client({ data: null, error: null })), { user: null, error: null });
  assert.deepEqual(await getSessionUser(client({ data: { claims: { sub: "" } }, error: null })), { user: null, error: null });

  const error = Object.assign(new Error("Invalid JWT signature"), { name: "AuthInvalidJwtError" });
  assert.deepEqual(await getSessionUser(client({ data: null, error })), { user: null, error });
});
