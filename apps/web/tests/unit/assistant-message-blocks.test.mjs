import assert from "node:assert/strict";
import test from "node:test";

import { parseInline, parseMessageBlocks } from "../../components/assistant/chat-format.ts";

test("düz metin satırları ve boş satır: baştaki/sondaki boşluk düşer, art arda boşluk tek olur", () => {
  assert.deepEqual(parseMessageBlocks("\nMerhaba\n\n\nNasılsın?\n\n"), [
    { kind: "text", text: "Merhaba" },
    { kind: "gap" },
    { kind: "text", text: "Nasılsın?" },
  ]);
});

test("numaralı ve madde satırları işaretinden ayrılır (asılı girinti için)", () => {
  assert.deepEqual(parseMessageBlocks("1. **Pazartesi** toplantı\n2) Salı\n- su iç\n* yürü\n• oku"), [
    { kind: "item", marker: "1.", ordered: true, text: "**Pazartesi** toplantı" },
    { kind: "item", marker: "2.", ordered: true, text: "Salı" },
    { kind: "item", marker: "•", ordered: false, text: "su iç" },
    { kind: "item", marker: "•", ordered: false, text: "yürü" },
    { kind: "item", marker: "•", ordered: false, text: "oku" },
  ]);
});

test("madde gibi görünen ama madde olmayan satırlar düz metin kalır", () => {
  const lines = ["**Kalın** başlangıç", "-5 derece", "10.30'da buluşalım", "2024. yılın planı", "#etiket"];
  assert.deepEqual(
    parseMessageBlocks(lines.join("\n")),
    lines.map((text) => ({ kind: "text", text })),
  );
});

test("başlık işaretsiz yazılır; yatay çizgi boşluk olur", () => {
  assert.deepEqual(parseMessageBlocks("## Hafta planı\nmetin\n---\nson"), [
    { kind: "heading", text: "Hafta planı" },
    { kind: "text", text: "metin" },
    { kind: "gap" },
    { kind: "text", text: "son" },
  ]);
});

test("tablo: ayraç satırı düşer, üstündeki satır başlık olur, hücreler ayrılır", () => {
  assert.deepEqual(parseMessageBlocks("| Gün | Odak | Süre |\n|---|:---:|---|\n| Pazartesi | Toplantı + taslak | 3 sa |"), [
    { kind: "row", cells: ["Gün", "Odak", "Süre"], header: true },
    { kind: "row", cells: ["Pazartesi", "Toplantı + taslak", "3 sa"], header: false },
  ]);
});

test("kod çiti: işaretler düşer, içerik tek blok; kapanmamış çit (akış sürerken) de blok olur", () => {
  assert.deepEqual(parseMessageBlocks("Örnek:\n```js\nconst a = 1;\n- liste değil\n```\nbitti"), [
    { kind: "text", text: "Örnek:" },
    { kind: "code", lines: ["const a = 1;", "- liste değil"] },
    { kind: "text", text: "bitti" },
  ]);
  assert.deepEqual(parseMessageBlocks("```\nyarım"), [{ kind: "code", lines: ["yarım"] }]);
});

test("satır içi: **kalın** ve `kod`; kapanmamış ** satır sonuna kadar kalın, kapanmamış ` düz metin", () => {
  assert.deepEqual(parseInline("Bu **önemli** ve `npm run build` komutu"), [
    { kind: "text", text: "Bu " },
    { kind: "bold", text: "önemli" },
    { kind: "text", text: " ve " },
    { kind: "code", text: "npm run build" },
    { kind: "text", text: " komutu" },
  ]);
  assert.deepEqual(parseInline("akarken **yarım"), [
    { kind: "text", text: "akarken " },
    { kind: "bold", text: "yarım" },
  ]);
  assert.deepEqual(parseInline("tek ` işaret"), [
    { kind: "text", text: "tek " },
    { kind: "text", text: "` işaret" },
  ]);
  assert.deepEqual(parseInline("boş ** ** ve ``"), [
    { kind: "text", text: "boş " },
    { kind: "bold", text: " " },
    { kind: "text", text: " ve " },
  ]);
});
