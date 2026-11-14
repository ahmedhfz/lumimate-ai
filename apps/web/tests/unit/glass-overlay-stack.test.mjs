import assert from "node:assert/strict";
import test from "node:test";
import { registerRouteHooks } from "./helpers/route-hooks.mjs";

// Uzantısız göreli içe aktarmalar (overlay-stack → close-request, scroll-lock) için modül kancaları.
registerRouteHooks();

// Katman yığınının dokunduğu kadar DOM: html dataset'i, body stili, kaydırma çubuğu ölçüsü.
globalThis.window ??= globalThis;
globalThis.innerWidth ??= 0;
globalThis.getComputedStyle ??= () => ({ paddingRight: "0px" });
globalThis.document = { documentElement: { dataset: {}, clientWidth: 0 }, body: { style: { overflow: "", paddingRight: "" } } };

const { watchCloseRequest } = await import("../../components/ui/glass/close-request.ts");
const { isTopLayer, pushLayer, removeLayer } = await import("../../components/ui/glass/overlay-stack.ts");

/**
 * Tarayıcının kapatma isteği yöneticisi (her izleyici ayrı grupta: katmanlar dokunarak açılmış gibi). `back()` Android
 * geri hareketidir: en üstteki etkin izleyiciye close olayı gider; izleyici yoksa false (tarayıcı sayfada geri gider).
 */
function installCloseWatcher({ throwOnCreate = false } = {}) {
  const manager = { stack: [], created: 0, destroyed: 0 };
  globalThis.CloseWatcher = class extends EventTarget {
    constructor() {
      super();
      if (throwOnCreate) throw new DOMException("Belge etkin değil", "InvalidStateError");
      manager.stack.push(this);
      manager.created += 1;
    }
    destroy() {
      const index = manager.stack.indexOf(this);
      if (index < 0) return;
      manager.stack.splice(index, 1);
      manager.destroyed += 1;
    }
  };
  manager.back = () => {
    const top = manager.stack.pop();
    if (!top) return false;
    top.dispatchEvent(new Event("close"));
    return true;
  };
  return manager;
}

function uninstallCloseWatcher() {
  delete globalThis.CloseWatcher;
}

/** Katman açar; kapatma isteğinde ebeveyn gibi davranır (kaydı tutar, React effect temizliği gibi katmanı kaldırır). */
function openLayer(id, closed) {
  pushLayer(id, () => {
    closed.push(id);
    removeLayer(id);
  });
}

test("watchCloseRequest: CloseWatcher yoksa hiçbir şey kurmaz, bırakma fonksiyonu güvenle çağrılır", () => {
  uninstallCloseWatcher();
  let calls = 0;
  const release = watchCloseRequest(() => (calls += 1));
  assert.doesNotThrow(release);
  assert.equal(calls, 0);
});

test("watchCloseRequest: geri hareketi geri çağrıyı bir kez çalıştırır; kapanmış izleyiciyi bırakmak zararsızdır", () => {
  const manager = installCloseWatcher();
  try {
    let calls = 0;
    const release = watchCloseRequest(() => (calls += 1));
    assert.equal(manager.back(), true);
    assert.equal(calls, 1);
    assert.doesNotThrow(release);
    // İkinci geri artık bu katmana gitmez (tarayıcı sayfada geri gider).
    assert.equal(manager.back(), false);
    assert.equal(calls, 1);
  } finally {
    uninstallCloseWatcher();
  }
});

test("watchCloseRequest: izleyici kurulamazsa (belge etkin değil) hata atmaz", () => {
  installCloseWatcher({ throwOnCreate: true });
  try {
    const release = watchCloseRequest(() => assert.fail("çağrılmamalı"));
    assert.doesNotThrow(release);
  } finally {
    uninstallCloseWatcher();
  }
});

test("geri yalnız en üstteki katmanı kapatır; iç içe katmanlar (panel → kamera → panel) birer birer kapanır", () => {
  const manager = installCloseWatcher();
  try {
    const closed = [];
    openLayer("sheet", closed);
    openLayer("camera", closed);
    openLayer("elevated", closed);
    assert.equal(isTopLayer("elevated"), true);
    assert.equal(document.documentElement.dataset.sheetOpen, "true");
    assert.equal(document.body.style.overflow, "hidden");

    assert.equal(manager.back(), true);
    assert.deepEqual(closed, ["elevated"]);
    assert.equal(isTopLayer("camera"), true);

    assert.equal(manager.back(), true);
    assert.deepEqual(closed, ["elevated", "camera"]);
    assert.equal(isTopLayer("sheet"), true);

    assert.equal(manager.back(), true);
    assert.deepEqual(closed, ["elevated", "camera", "sheet"]);
    assert.equal(document.documentElement.dataset.sheetOpen, undefined);
    assert.equal(document.body.style.overflow, "");

    // Açık katman kalmadı: geri tarayıcıya kalır (sayfada geri ya da kökte PWA'dan çıkış).
    assert.equal(manager.back(), false);
    assert.equal(manager.stack.length, 0);
  } finally {
    uninstallCloseWatcher();
  }
});

test("programla kapanan katmanın izleyicisi yok edilir: sonraki geri alttaki katmanı kapatır, yutulmaz", () => {
  const manager = installCloseWatcher();
  try {
    const closed = [];
    openLayer("sheet", closed);
    openLayer("camera", closed);
    // Kamera "Kameradan çık" ya da Esc ile kapandı (izleyici değil).
    removeLayer("camera");
    assert.equal(manager.destroyed, 1);
    assert.equal(manager.stack.length, 1);

    assert.equal(manager.back(), true);
    assert.deepEqual(closed, ["sheet"]);
    assert.equal(manager.back(), false);
  } finally {
    uninstallCloseWatcher();
  }
});

test("alttaki katman önce kapanırsa üstteki katmanın izleyicisi yerinde kalır", () => {
  const manager = installCloseWatcher();
  try {
    const closed = [];
    openLayer("sheet", closed);
    openLayer("camera", closed);
    removeLayer("sheet");
    assert.equal(isTopLayer("camera"), true);
    assert.equal(manager.back(), true);
    assert.deepEqual(closed, ["camera"]);
    assert.equal(manager.stack.length, 0);
    assert.equal(document.documentElement.dataset.sheetOpen, undefined);
  } finally {
    uninstallCloseWatcher();
  }
});

test("aynı katman iki kez eklenirse tek izleyici kurulur; kaldırma ve bileşen temizliği iki kez çağrılabilir", () => {
  const manager = installCloseWatcher();
  try {
    pushLayer("sheet", () => {});
    pushLayer("sheet", () => {});
    assert.equal(manager.created, 1);
    removeLayer("sheet");
    removeLayer("sheet");
    assert.equal(manager.destroyed, 1);
    assert.equal(document.documentElement.dataset.sheetOpen, undefined);
  } finally {
    uninstallCloseWatcher();
  }
});

test("CloseWatcher yoksa yığın eskisi gibi çalışır (Esc ve Tab en üstteki katmanda)", () => {
  uninstallCloseWatcher();
  pushLayer("sheet", () => assert.fail("çağrılmamalı"));
  pushLayer("camera", () => assert.fail("çağrılmamalı"));
  assert.equal(isTopLayer("camera"), true);
  removeLayer("camera");
  assert.equal(isTopLayer("sheet"), true);
  removeLayer("sheet");
  assert.equal(isTopLayer("sheet"), false);
  assert.equal(document.documentElement.dataset.sheetOpen, undefined);
});
