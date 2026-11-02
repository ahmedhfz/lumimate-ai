import assert from "node:assert/strict";
import test from "node:test";

import {
  applyRecognitionResults,
  EMPTY_SESSION,
  joinTranscript,
  mergeSegments,
  sessionText,
} from "../../components/nutrition/use-voice-input.ts";

// "Sesle söyle" sürekli dinleme metni: Web Speech API sonuç olaylarının (resultIndex + results) metne çevrilmesi.

const final = (transcript) => ({ transcript, isFinal: true });
const interim = (transcript) => ({ transcript, isFinal: false });

/** Olayları sırayla işler, her olaydan sonraki görünen metni döner. */
function run(events) {
  let session = EMPTY_SESSION;
  return events.map(([resultIndex, results]) => {
    session = applyRecognitionResults(session, resultIndex, results);
    return sessionText(session);
  });
}

test("masaüstü Chrome: ara sonuç canlı yazılır, kesinleşen parça bir kez sayılır", () => {
  const texts = run([
    [0, [interim("iki")]],
    [0, [interim("iki yumurta")]],
    [0, [final("iki yumurta")]],
    [1, [final("iki yumurta"), interim("bir dilim")]],
    [1, [final("iki yumurta"), final("bir dilim ekmek")]],
  ]);
  assert.deepEqual(texts, ["iki", "iki yumurta", "iki yumurta", "iki yumurta bir dilim", "iki yumurta bir dilim ekmek"]);
});

test("aynı sıradaki kesin sonuç yeniden gelirse yerine geçer, iki kez yazılmaz", () => {
  const texts = run([
    [0, [final("iki yumurta")]],
    [0, [final("iki yumurta")]],
    [0, [final("iki yumurta"), interim("çay")]],
  ]);
  assert.deepEqual(texts, ["iki yumurta", "iki yumurta", "iki yumurta çay"]);
});

test("resultIndex'ten önceki kesin sonuçlar korunur, atlanan sıra yine de okunur", () => {
  const [text] = run([[2, [final("iki yumurta"), final("bir ekmek"), interim("çay")]]]);
  assert.equal(text, "iki yumurta bir ekmek çay");
  // Saklanan kesin sonuç resultIndex'ten önceyse olaydaki farklı değeri ezmez (spec: değişmez).
  const [, second] = run([
    [0, [final("iki yumurta")]],
    [1, [final("başka metin"), interim("çay")]],
  ]);
  assert.equal(second, "iki yumurta çay");
});

test("Android: kesinleşen parçanın resultIndex'ten sonraki kopyası tekrar yazılmaz", () => {
  const texts = run([
    [0, [final("iki yumurta")]],
    [1, [final("iki yumurta"), final("iki yumurta")]],
    [2, [final("iki yumurta"), final("iki yumurta"), interim("bir ekmek")]],
    [2, [final("iki yumurta"), final("iki yumurta"), final("bir ekmek")]],
    [3, [final("iki yumurta"), final("iki yumurta"), final("bir ekmek"), final("bir ekmek")]],
  ]);
  assert.deepEqual(texts, ["iki yumurta", "iki yumurta", "iki yumurta bir ekmek", "iki yumurta bir ekmek", "iki yumurta bir ekmek"]);
});

test("Android: birikimli parça (öncekileri de içeren) öncekilerin yerine geçer", () => {
  const [all] = run([[1, [final("iki yumurta"), final("iki yumurta bir ekmek")]]]);
  assert.equal(all, "iki yumurta bir ekmek");
  // Yalnız son parçayı büyüten birikim de tekrar etmez.
  const [last] = run([[2, [final("çay"), final("iki yumurta"), final("iki yumurta bir ekmek")]]]);
  assert.equal(last, "çay iki yumurta bir ekmek");
  // Kesin gibi işaretlenmiş ara sonuç ("iki") gerçek kesin sonuçla ("iki yumurta") büyür.
  const [grown] = run([[1, [final("iki"), final("iki yumurta"), interim("iki yumurta ve çay")]]]);
  assert.equal(grown, "iki yumurta ve çay");
});

test("kesin sonuç aynı sırada ara sonuca dönerse eski kesin metin kalmaz", () => {
  const texts = run([
    [0, [final("iki")]],
    [0, [interim("iki yumurta")]],
  ]);
  assert.deepEqual(texts, ["iki", "iki yumurta"]);
});

test("geçersiz resultIndex 0 sayılır", () => {
  assert.equal(sessionText(applyRecognitionResults(EMPTY_SESSION, undefined, [final("çay")])), "çay");
  assert.equal(sessionText(applyRecognitionResults(EMPTY_SESSION, Number.NaN, [final("çay")])), "çay");
  assert.equal(sessionText(applyRecognitionResults(EMPTY_SESSION, -1, [final("çay")])), "çay");
});

test("mergeSegments: Türkçe harf, noktalama ve boşluk farkı tekrarı gizlemez", () => {
  assert.equal(mergeSegments(["İki yumurta.", "iki yumurta"]), "iki yumurta");
  assert.equal(mergeSegments(["  iki   yumurta ", "", "  "]), "iki yumurta");
  assert.equal(mergeSegments(["bir çay", "çay"]), "bir çay");
});

test("mergeSegments: farklı parçalar sözcük sınırında karşılaştırılır, kendiliğinden birleşmez", () => {
  assert.equal(mergeSegments(["su", "sucuk"]), "su sucuk");
  assert.equal(mergeSegments(["makarna", "karna"]), "makarna karna");
  assert.equal(mergeSegments(["ekmek", "yumurta ekmek"]), "ekmek yumurta ekmek");
  assert.equal(mergeSegments(["100 g pilav", "bir ayran"]), "100 g pilav bir ayran");
});

test("joinTranscript: biten oturumların metni korunur, oturumlar arası tekrar silinmez", () => {
  assert.equal(joinTranscript("iki yumurta ", "", "  bir   çay"), "iki yumurta bir çay");
  assert.equal(joinTranscript("", ""), "");
  assert.equal(joinTranscript("çay", "çay"), "çay çay");
});
