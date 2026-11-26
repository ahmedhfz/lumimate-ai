import assert from "node:assert/strict";
import test from "node:test";

const { initialKeyboardTracker, isTextEntry, KEYBOARD_MIN_SHRINK_PX, nextKeyboardTracker } = await import(
  "../../components/layout/keyboard-state.ts"
);

const step = (tracker, width, height, textEntry) => nextKeyboardTracker(tracker, { width, height, textEntry });

test("isTextEntry: metin alanları klavye açar, düğme/kaydırıcı/kutu açmaz", () => {
  assert.equal(isTextEntry({ tagName: "TEXTAREA", type: "textarea" }), true);
  assert.equal(isTextEntry({ tagName: "INPUT", type: "text" }), true);
  assert.equal(isTextEntry({ tagName: "INPUT", type: "search" }), true);
  assert.equal(isTextEntry({ tagName: "INPUT", type: "number" }), true);
  assert.equal(isTextEntry({ tagName: "DIV", isContentEditable: true }), true);
  assert.equal(isTextEntry({ tagName: "INPUT", type: "range" }), false);
  assert.equal(isTextEntry({ tagName: "INPUT", type: "checkbox" }), false);
  assert.equal(isTextEntry({ tagName: "INPUT", type: "text", inputMode: "none" }), false);
  assert.equal(isTextEntry({ tagName: "BUTTON", type: "button" }), false);
  assert.equal(isTextEntry({ tagName: "BODY" }), false);
  assert.equal(isTextEntry(null), false);
});

test("Android Chrome (resizes-content): alana dokununca pencere kısalır → açık; klavye kapanınca kapalı", () => {
  let tracker = initialKeyboardTracker(393, 750);
  tracker = step(tracker, 393, 750, true); // odak geldi, klavye henüz açılmadı
  assert.equal(tracker.open, false);
  tracker = step(tracker, 393, 472, true); // klavye açıldı (278 px)
  assert.equal(tracker.open, true);
  tracker = step(tracker, 393, 750, true); // geri tuşuyla klavye kapandı, odak alanda kaldı
  assert.equal(tracker.open, false);
});

test("adres çubuğunun gizlenip görünmesi klavye sayılmaz", () => {
  let tracker = initialKeyboardTracker(393, 750);
  tracker = step(tracker, 393, 806, true); // adres çubuğu gizlendi
  tracker = step(tracker, 393, 750, true); // yeniden göründü (56 px)
  assert.equal(tracker.open, false);
  tracker = step(tracker, 393, 806 - KEYBOARD_MIN_SHRINK_PX, true);
  assert.equal(tracker.open, true);
});

test("yazı alanı odakta değilken kısalma (pencere bölme) açık sayılmaz; açıkken odak çıksa da klavye kapanana kadar açık", () => {
  let tracker = initialKeyboardTracker(393, 750);
  tracker = step(tracker, 393, 420, false);
  assert.equal(tracker.open, false);
  tracker = step(tracker, 393, 750, false);
  tracker = step(tracker, 393, 472, true);
  assert.equal(tracker.open, true);
  tracker = step(tracker, 393, 472, false); // odak paneldeki düğmeye geçti, klavye kapanıyor
  assert.equal(tracker.open, true);
  tracker = step(tracker, 393, 750, false);
  assert.equal(tracker.open, false);
});

test("iOS (resizes-visual): innerHeight değişmez, açık hiç çıkmaz", () => {
  let tracker = initialKeyboardTracker(390, 664);
  tracker = step(tracker, 390, 664, true);
  assert.equal(tracker.open, false);
});

test("döndürünce ölçüt yeniden kurulur", () => {
  let tracker = initialKeyboardTracker(393, 750);
  tracker = step(tracker, 852, 340, false); // yataya döndü
  assert.deepEqual(tracker, { width: 852, fullHeight: 340, open: false });
  tracker = step(tracker, 852, 180, true); // yatayda klavye
  assert.equal(tracker.open, true);
});
