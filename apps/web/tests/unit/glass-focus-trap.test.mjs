import assert from "node:assert/strict";
import test from "node:test";

import { handleTrapTab, trapTabTarget } from "../../components/ui/glass/focus-trap.ts";
import { toastAnnouncement, toastDurationMs } from "../../components/ui/glass/toast-model.ts";

// --- Saf karar fonksiyonu ------------------------------------------------------------------------------------------

function region(items, extra = []) {
  const members = new Set([...items, ...extra]);
  return { contains: (node) => members.has(node), items };
}

const panel = "panel";
const panelRegion = region(["close", "name", "delete"], [panel, "note"]);
const toastRegion = region(["undo", "dismiss"]);

test("trapTabTarget: panel içinde doğal sekme sırası korunur", () => {
  assert.equal(trapTabTarget([panelRegion, toastRegion], "close", false, panel), null);
  assert.equal(trapTabTarget([panelRegion, toastRegion], "delete", true, panel), null);
  assert.equal(trapTabTarget([panelRegion, toastRegion], "undo", false, panel), null);
  // Panelin kendisinden ileri: tarayıcı ilk öğeye geçer.
  assert.equal(trapTabTarget([panelRegion, toastRegion], panel, false, panel), null);
});

test("trapTabTarget: panelin sonundan açık toast'ın Geri al'ına, toast'tan panelin başına geçer", () => {
  assert.equal(trapTabTarget([panelRegion, toastRegion], "delete", false, panel), "undo");
  assert.equal(trapTabTarget([panelRegion, toastRegion], "dismiss", false, panel), "close");
  // Shift+Tab: toast'ın ilk öğesinden panelin son öğesine, panelin başından toast'ın son öğesine.
  assert.equal(trapTabTarget([panelRegion, toastRegion], "undo", true, panel), "delete");
  assert.equal(trapTabTarget([panelRegion, toastRegion], "close", true, panel), "dismiss");
  assert.equal(trapTabTarget([panelRegion, toastRegion], panel, true, panel), "dismiss");
});

test("trapTabTarget: toast yoksa ya da boşsa panel kendi içinde sarar", () => {
  assert.equal(trapTabTarget([panelRegion], "delete", false, panel), "close");
  assert.equal(trapTabTarget([panelRegion], "close", true, panel), "delete");
  assert.equal(trapTabTarget([panelRegion, region([])], "delete", false, panel), "close");
});

test("trapTabTarget: dışarıdaki odak uca çekilir, hiç öğe yoksa karar çağırana kalır", () => {
  assert.equal(trapTabTarget([panelRegion, toastRegion], "page-link", false, panel), "close");
  assert.equal(trapTabTarget([panelRegion, toastRegion], null, true, panel), "dismiss");
  // Öğesi olmayan panel + açık toast: panelden Tab toast'a gider.
  assert.equal(trapTabTarget([region([], [panel]), toastRegion], panel, false, panel), "undo");
  assert.equal(trapTabTarget([region([], [panel])], panel, false, panel), null);
});

// --- DOM sarmalayıcısı (en küçük sahte DOM) ------------------------------------------------------------------------

class FakeElement {
  constructor(name, { children = [], visible = true } = {}) {
    this.name = name;
    this.children = children;
    this.visible = visible;
  }

  contains(node) {
    return node === this || this.children.some((child) => child === node || child.contains?.(node));
  }

  querySelectorAll() {
    return this.children.flatMap((child) => [child, ...child.querySelectorAll()]).filter((child) => child.focusable);
  }

  getClientRects() {
    return this.visible ? [{}] : [];
  }

  focus() {
    globalThis.document.activeElement = this;
  }
}

function button(name, options) {
  const element = new FakeElement(name, options);
  element.focusable = true;
  return element;
}

function setupDom({ toastOpen }) {
  const close = button("close");
  const name = button("name");
  const remove = button("delete");
  const sheet = new FakeElement("panel", { children: [close, name, remove] });
  const undo = button("undo");
  // Mobilde kapat düğmesi display: none (getClientRects boş): sekme sırasına girmez.
  const dismiss = button("dismiss", { visible: false });
  const toast = new FakeElement("toast", { children: [undo, dismiss] });
  globalThis.HTMLElement = FakeElement;
  globalThis.getComputedStyle = () => ({ visibility: "visible" });
  globalThis.document = {
    activeElement: null,
    querySelector: (selector) => (toastOpen && selector === '.lm-toast[data-state="open"]' ? toast : null),
  };
  return { sheet, close, name, remove, undo };
}

function tab(shiftKey = false) {
  return {
    shiftKey,
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
  };
}

test("handleTrapTab: açık panelde Tab döngüsü toast'ın Geri al'ına ulaşır ve geri döner", () => {
  const { sheet, close, remove, undo } = setupDom({ toastOpen: true });

  remove.focus();
  let event = tab();
  assert.equal(handleTrapTab(event, sheet), true);
  assert.equal(event.defaultPrevented, true);
  assert.equal(document.activeElement, undo);

  // Görünmeyen kapat düğmesi atlanır: Geri al toast'ın son öğesidir, Tab panelin başına sarar.
  event = tab();
  handleTrapTab(event, sheet);
  assert.equal(document.activeElement, close);

  event = tab(true);
  handleTrapTab(event, sheet);
  assert.equal(document.activeElement, undo);

  event = tab(true);
  handleTrapTab(event, sheet);
  assert.equal(document.activeElement, remove);
});

test("handleTrapTab: toast kapalıyken panel kendi içinde sarar, ortadaki öğede tarayıcıya bırakır", () => {
  const { sheet, close, name, remove } = setupDom({ toastOpen: false });

  remove.focus();
  handleTrapTab(tab(), sheet);
  assert.equal(document.activeElement, close);

  name.focus();
  const event = tab();
  handleTrapTab(event, sheet);
  assert.equal(event.defaultPrevented, false);
  assert.equal(document.activeElement, name);
});

test("handleTrapTab: odaklanabilir öğe yoksa false döner (Sheet paneli odaklar)", () => {
  setupDom({ toastOpen: false });
  const empty = new FakeElement("panel");
  assert.equal(handleTrapTab(tab(), empty), false);
});

// --- Toast süresi ve duyurusu ----------------------------------------------------------------------------------------

test("toast: Geri al'lı toast 10 sn, diğerleri 5 sn görünür", () => {
  assert.equal(toastDurationMs(false), 5000);
  assert.equal(toastDurationMs(true), 10000);
});

test("toast: canlı bölge geri alma düğmesini de duyurur", () => {
  assert.equal(toastAnnouncement("Profil güncellendi"), "Profil güncellendi");
  assert.equal(
    toastAnnouncement("Bellek kaydı silindi", "Geri al"),
    "Bellek kaydı silindi. Geri al düğmesiyle geri alabilirsin.",
  );
});
