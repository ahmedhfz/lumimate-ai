import assert from "node:assert/strict";
import test from "node:test";

// Tur içi takma kimlikler: gerçek UUID modele gitmez; bilinmeyen ad temiz hata döner; saklanan sonuç yeni turda
// yeniden adlandırılır.
const {
  REF_PREFIXES,
  aliasFor,
  collectRefBindings,
  createRefTable,
  lookupRef,
  parseRefBindings,
  rebindRefs,
  resolveRef,
} = await import("../../lib/ai/tools/refs.ts");

const TASK_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const TASK_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const MEAL_A = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

test("önekler benzersiz", () => {
  const prefixes = Object.values(REF_PREFIXES);
  assert.equal(new Set(prefixes).size, prefixes.length);
});

test("aliasFor türe göre sırayla numaralar ve aynı kayda hep aynı adı verir", () => {
  const table = createRefTable();
  assert.equal(aliasFor(table, "task", TASK_A), "t1");
  assert.equal(aliasFor(table, "task", TASK_B), "t2");
  assert.equal(aliasFor(table, "meal_entry", MEAL_A), "m1");
  assert.equal(aliasFor(table, "task", TASK_A), "t1");
  assert.deepEqual(lookupRef(table, "T2"), { kind: "task", id: TASK_B });
});

test("resolveRef gerçek kimliği verir; bilinmeyen ya da başka türe ait ad unknown_ref döner", () => {
  const table = createRefTable();
  aliasFor(table, "task", TASK_A);
  aliasFor(table, "meal_entry", MEAL_A);

  assert.deepEqual(resolveRef(table, "task", " T1 "), { ok: true, value: TASK_A });

  const unknown = resolveRef(table, "task", "t9");
  assert.equal(unknown.ok, false);
  assert.equal(unknown.error.code, "unknown_ref");
  assert.match(unknown.error.message, /t9 bu konuşmada tanımlı değil/);

  const wrongKind = resolveRef(table, "task", "m1");
  assert.equal(wrongKind.ok, false);
  assert.equal(wrongKind.error.code, "unknown_ref");
  assert.doesNotMatch(wrongKind.error.message, /cccc/);
});

test("saklanan sonuç yeni turda aynı kayıtların yeni adlarına çevrilir", () => {
  const first = createRefTable();
  aliasFor(first, "task", TASK_B); // t1 → B
  const alias = aliasFor(first, "task", TASK_A); // t2 → A
  const modelResult = { task: alias, title: "t2 başlıklı not", items: [{ id: alias }] };
  const bindings = collectRefBindings(first, modelResult);
  assert.deepEqual(bindings, [{ alias: "t2", kind: "task", id: TASK_A }]);

  const second = createRefTable();
  aliasFor(second, "task", TASK_A); // bu turda A → t1
  const rebound = rebindRefs(second, modelResult, bindings);
  assert.deepEqual(rebound, { task: "t1", title: "t2 başlıklı not", items: [{ id: "t1" }] });

  const third = createRefTable();
  aliasFor(third, "task", TASK_B); // t1 başka kayıtta
  assert.equal(rebindRefs(third, modelResult, bindings).task, "t2");
  assert.deepEqual(lookupRef(third, "t2"), { kind: "task", id: TASK_A });
});

test("parseRefBindings bozuk girdiyi atar", () => {
  assert.deepEqual(parseRefBindings(null), []);
  assert.deepEqual(
    parseRefBindings([{ alias: "t1", kind: "task", id: TASK_A }, { alias: "x", kind: "nope", id: "1" }, "t1"]),
    [{ alias: "t1", kind: "task", id: TASK_A }],
  );
});
