import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { registerRouteHooks } from "./helpers/route-hooks.mjs";

// Hızlı giriş: paylaş menüsünden gelen alanlardan görev başlığı (lib/share-target.ts), ?add= parametreleri
// (lib/quick-entry.ts), /share yönlendirmesi ve manifest kısayolları/paylaşım hedefi. Saf fonksiyonlar; ağ yok.
registerRouteHooks();

const { SHARED_TEXT_MAX, sharedTaskTitle } = await import("../../lib/share-target.ts");
const { clearQuickAddFromUrl, quickEntryUrls, readQuickAdd, taskEntryHref, withoutQuickAdd } = await import(
  "../../lib/quick-entry.ts"
);
const { GET: share, POST: sharePost } = await import("../../app/share/route.ts");
const { default: manifest } = await import("../../app/manifest.ts");
const { NextRequest } = await import("next/server");

const PUBLIC_DIR = new URL("../../public/", import.meta.url);

// --- Paylaşılan içerikten başlık -------------------------------------------------------------------------------------

test("paylaşım: Chrome sayfa paylaşımı (başlık + text içinde bağlantı, url boş)", () => {
  assert.equal(
    sharedTaskTitle({ title: "Ekşi mayalı ekmek tarifi", text: "https://example.com/tarif/ekmek", url: "" }),
    "Ekşi mayalı ekmek tarifi https://example.com/tarif/ekmek",
  );
});

test("paylaşım: bağlantı url alanında gelirse de korunur; metin aynı bağlantıyı tekrar etmez", () => {
  assert.equal(
    sharedTaskTitle({ title: "Makale", text: "", url: "https://example.com/a?b=1" }),
    "Makale https://example.com/a?b=1",
  );
  assert.equal(
    sharedTaskTitle({ title: "", text: "https://example.com/a", url: "https://example.com/a" }),
    "https://example.com/a",
  );
});

test("paylaşım: yalnız bağlantı ya da yalnız metin", () => {
  assert.equal(sharedTaskTitle({ text: "https://youtu.be/abc123?si=xyz" }), "https://youtu.be/abc123?si=xyz");
  assert.equal(sharedTaskTitle({ text: "  Faturayı öde  " }), "Faturayı öde");
  assert.equal(sharedTaskTitle({ title: "Alışveriş listesi" }), "Alışveriş listesi");
  assert.equal(sharedTaskTitle({}), "");
  assert.equal(sharedTaskTitle({ title: null, text: "   ", url: null }), "");
});

test("paylaşım: metnin içindeki bağlantı sona alınır, yanında kalan ayraç ve noktalama temizlenir", () => {
  assert.equal(
    sharedTaskTitle({ text: "Şuna bir bak: https://example.com/haber" }),
    "Şuna bir bak https://example.com/haber",
  );
  assert.equal(
    sharedTaskTitle({ text: "Toplantı notları (https://example.com/notlar)." }),
    "Toplantı notları https://example.com/notlar",
  );
  assert.equal(
    sharedTaskTitle({ text: "Bunu oku https://example.com/a, sonra yorum yaz" }),
    "Bunu oku, sonra yorum yaz https://example.com/a",
  );
  // Parantezli bağlantı (Vikipedi) eşi olan kapanışı korur.
  assert.equal(
    sharedTaskTitle({ text: "https://tr.wikipedia.org/wiki/Ankara_(il)" }),
    "https://tr.wikipedia.org/wiki/Ankara_(il)",
  );
});

test("paylaşım: başlık metnin tekrarıysa biri alınır; ikisi farklıysa 'başlık: metin'", () => {
  assert.equal(
    sharedTaskTitle({ title: "Haftalık plan", text: "Haftalık plan https://example.com/p" }),
    "Haftalık plan https://example.com/p",
  );
  assert.equal(
    sharedTaskTitle({ title: "Market", text: "Market — süt, ekmek, yumurta" }),
    "Market — süt, ekmek, yumurta",
  );
  assert.equal(sharedTaskTitle({ title: "Alışveriş", text: "süt, ekmek" }), "Alışveriş: süt, ekmek");
  assert.equal(sharedTaskTitle({ title: "Not:", text: "yarın ara" }), "Not: yarın ara");
});

test("paylaşım: seçili metin (tırnaklı) ve metin parçası bağlantısı", () => {
  assert.equal(
    sharedTaskTitle({
      title: "Uyku düzeni rehberi",
      text: "“Yatmadan bir saat önce ekranı kapat” https://example.com/uyku#:~:text=Yatmadan",
    }),
    "Uyku düzeni rehberi: Yatmadan bir saat önce ekranı kapat https://example.com/uyku#:~:text=Yatmadan",
  );
  assert.equal(sharedTaskTitle({ text: "“Süt” ve “ekmek” al" }), "“Süt” ve “ekmek” al", "çok parçalı alıntı korunur");
});

test("paylaşım: uzun metin sözcük sınırında kısaltılır, bağlantı kesilmez", () => {
  const words = Array.from({ length: 60 }, (_, index) => `kelime${index}`).join(" ");
  const link = `https://example.com/${"yol/".repeat(40)}son?x=1`;
  const result = sharedTaskTitle({ text: `${words} ${link}` });
  assert.ok(result.endsWith(` ${link}`), "bağlantı olduğu gibi sonda");
  const label = result.slice(0, -link.length - 1);
  assert.ok(Array.from(label).length <= SHARED_TEXT_MAX, `etiket ${Array.from(label).length} karakter`);
  assert.ok(label.endsWith("…"));
  assert.match(label, /kelime\d+…$/u, "sözcük yarıdan bölünmez");
});

test("paylaşım: emoji yarıdan bölünmez; görünmez ve kontrol karakterleri atılır", () => {
  const result = sharedTaskTitle({ text: `${"😀".repeat(200)}` });
  assert.equal(Array.from(result).length, SHARED_TEXT_MAX);
  assert.ok(!/[\uD800-\uDBFF]…/u.test(result));
  assert.equal(sharedTaskTitle({ text: "Ara​‮mızı\u0000\n\tdüzenle" }), "Aramızı düzenle");
});

test("paylaşım: http(s) dışındaki adresler bağlantı sayılmaz", () => {
  assert.equal(sharedTaskTitle({ text: "javascript:alert(1)" }), "javascript:alert(1)");
  assert.equal(sharedTaskTitle({ title: "Dosya", url: "file:///etc/passwd" }), "Dosya");
  assert.equal(sharedTaskTitle({ text: "https:// bozuk" }), "https:// bozuk");
});

// --- ?add= parametreleri ---------------------------------------------------------------------------------------------

test("readQuickAdd görev ve öğün girişlerini tanır, bilinmeyeni yok sayar", () => {
  assert.deepEqual(readQuickAdd(new URLSearchParams("add=task")), { kind: "task", title: "" });
  assert.deepEqual(readQuickAdd(new URLSearchParams("add=task&title=S%C3%BCt+al")), { kind: "task", title: "Süt al" });
  assert.deepEqual(readQuickAdd(new URLSearchParams("add=task&title=a%0A%0Ab")), { kind: "task", title: "a b" });
  assert.equal(readQuickAdd(new URLSearchParams(`add=task&title=${"x".repeat(5000)}`)).title.length, 2000);
  assert.deepEqual(readQuickAdd(new URLSearchParams("add=meal")), { kind: "meal", method: null });
  assert.deepEqual(readQuickAdd(new URLSearchParams("add=meal&method=camera")), { kind: "meal", method: "camera" });
  assert.deepEqual(readQuickAdd(new URLSearchParams("add=meal&method=voice")), { kind: "meal", method: null });
  assert.equal(readQuickAdd(new URLSearchParams("")), null);
  assert.equal(readQuickAdd(new URLSearchParams("add=habit")), null);
});

test("withoutQuickAdd yalnız hızlı giriş parametrelerini siler", () => {
  assert.equal(withoutQuickAdd(new URLSearchParams("add=task&title=x")), "");
  assert.equal(withoutQuickAdd(new URLSearchParams("view=week&add=meal&method=camera")), "?view=week");
  assert.equal(withoutQuickAdd(new URLSearchParams("tab=ai-memory")), "?tab=ai-memory");
});

test("clearQuickAddFromUrl adresi bir sonraki görev turunda, geçmişe kayıt eklemeden temizler", () => {
  const calls = [];
  const timers = [];
  const previous = globalThis.window;
  globalThis.window = {
    location: { href: "https://app.example/dashboard/nutrition?view=week&add=meal&method=camera#x" },
    history: { replaceState: (...args) => calls.push(args) },
    setTimeout: (fn) => timers.push(fn),
  };
  try {
    clearQuickAddFromUrl();
    assert.equal(calls.length, 0, "aynı turda yazılmaz (Next'in history yaması henüz kurulmamış olabilir)");
    timers.splice(0).forEach((fn) => fn());
    assert.deepEqual(calls, [[null, "", "/dashboard/nutrition?view=week#x"]]);

    // Parametre yoksa (ör. başka bir yerden temizlendiyse) dokunulmaz.
    globalThis.window.location.href = "https://app.example/dashboard/today";
    clearQuickAddFromUrl();
    timers.splice(0).forEach((fn) => fn());
    assert.equal(calls.length, 1);
  } finally {
    globalThis.window = previous;
  }
});

test("taskEntryHref başlığı kodlar; kısayol adresiyle aynı biçim", () => {
  assert.equal(taskEntryHref(), quickEntryUrls.task);
  const href = taskEntryHref("Oku https://example.com/a?b=1&c=2");
  assert.equal(href, "/dashboard/today?add=task&title=Oku+https%3A%2F%2Fexample.com%2Fa%3Fb%3D1%26c%3D2");
  assert.deepEqual(readQuickAdd(new URL(href, "http://localhost").searchParams), {
    kind: "task",
    title: "Oku https://example.com/a?b=1&c=2",
  });
});

// --- /share --------------------------------------------------------------------------------------------------------

test("/share paylaşılanı başlığa çevirip görev paneline yönlendirir (303, aynı origin)", async () => {
  const response = await share(
    new NextRequest(
      "https://app.example/share?title=Ekmek+tarifi&text=https%3A%2F%2Fexample.com%2Fekmek&url=",
    ),
  );
  assert.equal(response.status, 303);
  const location = new URL(response.headers.get("location"));
  assert.equal(location.origin, "https://app.example");
  assert.equal(location.pathname, "/dashboard/today");
  assert.deepEqual(readQuickAdd(location.searchParams), {
    kind: "task",
    title: "Ekmek tarifi https://example.com/ekmek",
  });

  const empty = await share(new NextRequest("https://app.example/share"));
  assert.equal(new URL(empty.headers.get("location")).search, "?add=task");
});

// Worker yokken (ilk açılış, kapatma yolu) POST sunucuya düşer: metin kurtarılır, fotoğraf işlenmez ("yeniden paylaş").
test("/share POST yedeği: metin görev paneline, fotoğraf Beslenme'de yeniden paylaş notuna gider", async () => {
  const post = (form) => sharePost(new NextRequest("https://app.example/share", { method: "POST", body: form }));

  const text = new FormData();
  text.set("title", "Makale");
  text.set("text", "https://example.com/a");
  const textResponse = await post(text);
  assert.equal(textResponse.status, 303);
  const textLocation = new URL(textResponse.headers.get("location"));
  assert.equal(textLocation.pathname, "/dashboard/today");
  assert.deepEqual(readQuickAdd(textLocation.searchParams), { kind: "task", title: "Makale https://example.com/a" });

  const photo = new FormData();
  photo.set("text", "öğle");
  photo.set("media", new File([new Uint8Array([1, 2, 3])], "tabak.jpg", { type: "image/jpeg" }));
  const photoLocation = new URL((await post(photo)).headers.get("location"));
  assert.equal(photoLocation.pathname, "/dashboard/nutrition");
  assert.deepEqual(readQuickAdd(photoLocation.searchParams), { kind: "meal", method: "shared", shared: { problem: "retry" } });

  const pdf = new FormData();
  pdf.set("media", new File([new Uint8Array([1])], "a.pdf", { type: "application/pdf" }));
  assert.deepEqual(readQuickAdd(new URL((await post(pdf)).headers.get("location")).searchParams).shared, { problem: "unsupported" });

  const broken = await sharePost(
    new NextRequest("https://app.example/share", { method: "POST", headers: { "content-type": "multipart/form-data; boundary=x" }, body: "bozuk" }),
  );
  assert.equal(broken.status, 303);
  assert.deepEqual(readQuickAdd(new URL(broken.headers.get("location")).searchParams).shared, { problem: "retry" });
});

// --- Manifest --------------------------------------------------------------------------------------------------------

function pngInfo(path) {
  const bytes = readFileSync(path);
  assert.equal(bytes.subarray(1, 4).toString("ascii"), "PNG", path);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), colorType: bytes[25] };
}

test("manifest: üç kısayol kapsam içinde, ikonları 96/192 PNG (maskable opak, any saydam)", () => {
  const data = manifest();
  assert.equal(data.scope, "/");
  assert.deepEqual(
    data.shortcuts.map((shortcut) => [shortcut.name, shortcut.url]),
    [
      ["Görev ekle", "/dashboard/today?add=task"],
      ["Öğün ekle", "/dashboard/nutrition?add=meal"],
      ["Öğün fotoğrafı", "/dashboard/nutrition?add=meal&method=camera"],
    ],
  );
  for (const shortcut of data.shortcuts) {
    assert.ok(new URL(shortcut.url, "https://app.example/").pathname.startsWith(data.scope));
    assert.deepEqual(readQuickAdd(new URL(shortcut.url, "https://app.example").searchParams)?.kind ?? null, shortcut.url.includes("meal") ? "meal" : "task");
    assert.equal(shortcut.icons.length, 4);
    for (const icon of shortcut.icons) {
      assert.equal(icon.type, "image/png");
      assert.match(icon.src, /^\/icons\/shortcut-[a-z0-9-]+\.png$/);
      const file = new URL(icon.src.slice(1), PUBLIC_DIR);
      assert.ok(existsSync(file), icon.src);
      const { width, height, colorType } = pngInfo(file);
      assert.equal(`${width}x${height}`, icon.sizes, icon.src);
      // PNG renk tipi: 2 = RGB (opak), 6 = RGBA.
      assert.equal(colorType, icon.purpose === "maskable" ? 2 : 6, icon.src);
    }
    assert.deepEqual(
      shortcut.icons.map((icon) => `${icon.sizes} ${icon.purpose}`).sort(),
      ["192x192 any", "192x192 maskable", "96x96 any", "96x96 maskable"],
    );
  }
});

test("manifest: paylaşım hedefi POST multipart ile /share'e title/text/url ve görseli gönderir", () => {
  assert.deepEqual(manifest().share_target, {
    action: "/share",
    method: "POST",
    enctype: "multipart/form-data",
    params: { title: "title", text: "text", url: "url", files: [{ name: "media", accept: ["image/*"] }] },
  });
});

test("readQuickAdd paylaşılan fotoğrafı kimliğiyle ya da nedeniyle okur; withoutQuickAdd parametrelerini siler", () => {
  assert.deepEqual(readQuickAdd(new URLSearchParams("add=meal&method=shared&share=0f8b6c1e-1111-4222-8333-444455556666")), {
    kind: "meal",
    method: "shared",
    shared: { id: "0f8b6c1e-1111-4222-8333-444455556666" },
  });
  assert.deepEqual(readQuickAdd(new URLSearchParams("add=meal&method=shared&share_error=too-large")), {
    kind: "meal",
    method: "shared",
    shared: { problem: "too-large" },
  });
  // Bozuk kimlik ya da bilinmeyen neden: "alınamadı" denir, adres içeriği sayfaya taşınmaz.
  assert.deepEqual(readQuickAdd(new URLSearchParams("add=meal&method=shared&share=../x")).shared, { problem: "failed" });
  assert.deepEqual(readQuickAdd(new URLSearchParams("add=meal&method=shared&share_error=<b>")).shared, { problem: "failed" });
  assert.equal(withoutQuickAdd(new URLSearchParams("add=meal&method=shared&share=abcdefgh-1&share_error=retry&view=week")), "?view=week");
});

test("öğün hatırlatmasının adresi paneli o öğünle açar; bilinmeyen öğün yok sayılır ve parametre adresten silinir", () => {
  assert.deepEqual(readQuickAdd(new URLSearchParams("add=meal&meal=dinner")), { kind: "meal", method: null, meal: "dinner" });
  assert.deepEqual(readQuickAdd(new URLSearchParams("add=meal&method=camera&meal=breakfast")), {
    kind: "meal",
    method: "camera",
    meal: "breakfast",
  });
  assert.deepEqual(readQuickAdd(new URLSearchParams("add=meal&meal=brunch")), { kind: "meal", method: null });
  assert.equal(withoutQuickAdd(new URLSearchParams("add=meal&meal=lunch&view=week")), "?view=week");
});