import assert from "node:assert/strict";
import test from "node:test";
import { runSessionTransition, SessionEpochGuard } from "../src/auth/sessionMachine.ts";

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

test("sign-out, devam eden bootstrap sonucunun session yazmasını engeller", async () => {
  const guard = new SessionEpochGuard();
  const pending = deferred();
  const commits = [];
  const signIn = runSessionTransition({
    guard,
    session: { userId: "user-a" },
    bootstrap: () => pending.promise,
    onBootstrapping() {},
    onCommit: (transition) => commits.push(transition.phase),
  });
  const signOut = runSessionTransition({
    guard,
    session: null,
    bootstrap: async () => {},
    onBootstrapping() {},
    onCommit: (transition) => commits.push(transition.phase),
  });

  pending.resolve();
  await Promise.all([signIn, signOut]);
  assert.deepEqual(commits, ["signed_out"]);
});

test("daha yeni sign-in, eski bootstrap tamamlanmasını geçersiz kılar", async () => {
  const guard = new SessionEpochGuard();
  const first = deferred();
  const second = deferred();
  const committedUsers = [];
  const run = (session, promise) => runSessionTransition({
    guard,
    session,
    bootstrap: () => promise,
    onBootstrapping() {},
    onCommit: (transition) => {
      if (transition.phase === "signed_in") committedUsers.push(transition.session.userId);
    },
  });

  const firstRun = run({ userId: "user-a" }, first.promise);
  const secondRun = run({ userId: "user-b" }, second.promise);
  second.resolve();
  first.resolve();
  await Promise.all([firstRun, secondRun]);
  assert.deepEqual(committedUsers, ["user-b"]);
});

test("bootstrap edilmiş kullanıcının token refresh event'i bootstrapping'e düşmez", async () => {
  const guard = new SessionEpochGuard();
  const events = [];
  await runSessionTransition({
    guard,
    session: { userId: "user-a" },
    bootstrap: async () => events.push("bootstrap"),
    isBootstrapped: (session) => session.userId === "user-a",
    onBootstrapping: () => events.push("bootstrapping"),
    onCommit: (transition) => events.push(transition.phase),
  });

  assert.deepEqual(events, ["signed_in"]);
});

test("invalidate sonrası geç gelen bootstrap hatası UI state'ine yazılmaz", async () => {
  const guard = new SessionEpochGuard();
  const pending = deferred();
  const commits = [];
  const run = runSessionTransition({
    guard,
    session: { userId: "user-a" },
    bootstrap: () => pending.promise,
    onBootstrapping() {},
    onCommit: (transition) => commits.push(transition.phase),
  });

  guard.invalidate();
  pending.reject(new Error("stale"));
  await run;
  assert.deepEqual(commits, []);
});
