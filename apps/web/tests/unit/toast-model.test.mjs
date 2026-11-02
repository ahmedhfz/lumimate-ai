import assert from "node:assert/strict";
import test from "node:test";
import { toastAnnouncement, toastDurationMs } from "../../components/ui/glass/toast-model.ts";

// Toast'ın "Tekrar dene" ve kısa onay kuralları (temel süre/duyuru testleri glass-focus-trap.test.mjs içindedir).

test("toast: düğmeli toast (Geri al ya da Tekrar dene) 10 sn, kısa onay 3 sn, diğerleri 5 sn", () => {
  assert.equal(toastDurationMs(true), 10000);
  assert.equal(toastDurationMs(true, true), 10000, "düğmeli toast kısa olamaz: düğmeye ulaşma hakkı korunur");
  assert.equal(toastDurationMs(false, true), 3000);
  assert.equal(toastDurationMs(false), 5000);
});

test("toast: Tekrar dene düğmesi geri alma gibi değil, yeniden deneme olarak duyurulur", () => {
  assert.equal(
    toastAnnouncement("Görev eklenemedi", "Tekrar dene", "retry"),
    "Görev eklenemedi. Tekrar dene düğmesiyle yeniden deneyebilirsin.",
  );
  assert.equal(
    toastAnnouncement("Görev silindi", "Geri al", "undo"),
    "Görev silindi. Geri al düğmesiyle geri alabilirsin.",
  );
  assert.equal(toastAnnouncement("Görev geri yüklendi"), "Görev geri yüklendi");
});
