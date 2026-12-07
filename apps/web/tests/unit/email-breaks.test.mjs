import assert from "node:assert/strict";
import test from "node:test";

// E-posta adreslerinin satır kırma parçaları (lib/features/calendar/email-breaks.ts): "@"ten sonra ve yerel kısmın
// noktalarından önce kırılır, alan adı bütün kalır, parçalar birleşince metnin kendisidir.
const { emailBreakSegments } = await import("../../lib/features/calendar/email-breaks.ts");

test("e-posta yoksa metin tek parçadır", () => {
  assert.deepEqual(emailBreakSegments("Kişisel"), ["Kişisel"]);
  assert.deepEqual(emailBreakSegments(""), [""]);
});

test("adres @'ten sonra ve yerel kısmın noktalarından önce bölünür; alan adı bütün kalır", () => {
  assert.deepEqual(emailBreakSegments("cok.uzun.adres@gmail.com"), ["cok", ".uzun", ".adres@", "gmail.com"]);
  assert.deepEqual(emailBreakSegments("is.hesabi@ornek-sirket.com.tr"), ["is", ".hesabi@", "ornek-sirket.com.tr"]);
  assert.deepEqual(emailBreakSegments("a@b.co"), ["a@", "b.co"]);
});

test("cümle içindeki adresler bölünür, çevredeki metin korunur", () => {
  const text = "10:00 – 11:00 · denetim.is@sirket.example.com";
  assert.deepEqual(emailBreakSegments(text), ["10:00 – 11:00 · denetim", ".is@", "sirket.example.com"]);
  const two = "a.b@x.com ve c@y.com hesaplarının bağlantısı yenilenmeli.";
  assert.deepEqual(emailBreakSegments(two), ["a", ".b@", "x.com ve c@", "y.com hesaplarının bağlantısı yenilenmeli."]);
});

test("parçalar birleşince metnin kendisidir", () => {
  for (const text of [
    "cok.uzun.bir.google.hesabi.adresi.ornegi@gmail.com hesabının takvimini Lumi artık göremez.",
    "Varsayılan hesap is.hesabi@ornek-sirket.com.tr olur.",
    "..garip..@adres..com",
    "@ yalnız işaret",
  ]) {
    assert.equal(emailBreakSegments(text).join(""), text);
  }
});
