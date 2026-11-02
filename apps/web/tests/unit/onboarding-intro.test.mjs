import assert from "node:assert/strict";
import test from "node:test";

import {
  birthKeyFromParts,
  birthPartsFromKey,
  birthYearBounds,
  clampBirthParts,
  daysInMonth,
  initialBirthSelection,
  isBirthdayOn,
} from "../../lib/onboarding/birth-date.ts";
import {
  clampHeightCm,
  clampWeightDg,
  countUpProgress,
  HEIGHT_BOX_PX,
  heightBoxZoom,
  heightReadLine,
  heightRulerOffset,
  HEIGHT_MAX_CM,
  HEIGHT_MIN_CM,
  weightRulerOffset,
} from "../../lib/onboarding/body-metrics.ts";
import {
  introPageForPath,
  introStateAfterWelcome,
  markIntroDone,
  needsWelcome,
  pendingAutoIntro,
  resetIntroState,
} from "../../lib/onboarding/intro-state.ts";

const none = new Set();

test("tanışma yalnız yeni hesapta açılır", () => {
  assert.equal(needsWelcome(null, false), true);
  // Mevcut hesap ya da durumu okunamayan hesap tanışmaya düşmez.
  assert.equal(needsWelcome(null, true), false);
  assert.equal(needsWelcome(null, null), false);
  assert.equal(needsWelcome(introStateAfterWelcome(), false), false);
});

test("önce tanışma, sonra bulunulan sayfanın bekleyen tanıtımı açılır", () => {
  assert.equal(pendingAutoIntro({ introState: null, onboardingCompleted: false, page: "plan", dismissed: none }), "welcome");
  const afterWelcome = introStateAfterWelcome();
  assert.equal(pendingAutoIntro({ introState: afterWelcome, onboardingCompleted: false, page: "plan", dismissed: none }), "plan");
  assert.equal(pendingAutoIntro({ introState: afterWelcome, onboardingCompleted: false, page: null, dismissed: none }), null);
  // Bu oturumda kapatılan tanıtım meta yazımı gecikse de yeniden açılmaz.
  assert.equal(
    pendingAutoIntro({ introState: afterWelcome, onboardingCompleted: false, page: "plan", dismissed: new Set(["plan"]) }),
    null,
  );
  // Mevcut hesapta (intro_state yok, onboarding tamamlanmış) hiçbir tanıtım kendiliğinden açılmaz.
  for (const page of ["today", "plan", "assistant", "nutrition", "progress"]) {
    assert.equal(pendingAutoIntro({ introState: null, onboardingCompleted: true, page, dismissed: none }), null);
  }
});

test("tanıtım durumu: tamamlanan işaretlenir, yeniden göster tanışmayı açmaz", () => {
  const done = markIntroDone(introStateAfterWelcome(), "today");
  assert.equal(done.today, true);
  assert.equal(done.plan, false);
  assert.deepEqual(markIntroDone(null, "nutrition"), { nutrition: true });
  const reset = resetIntroState();
  assert.equal(reset.welcome, true);
  assert.ok(["today", "plan", "assistant", "nutrition", "progress"].every((page) => reset[page] === false));
});

test("rota → tanıtım eşlemesi", () => {
  assert.equal(introPageForPath("/dashboard/companion"), "assistant");
  assert.equal(introPageForPath("/dashboard/today/"), "today");
  assert.equal(introPageForPath("/dashboard/day-flow"), null);
  assert.equal(introPageForPath("/dashboard/settings"), null);
});

test("doğum günü çarkı: gün ve yıl sınırları", () => {
  assert.equal(daysInMonth(2, 2024), 29);
  assert.equal(daysInMonth(2, 2026), 28);
  assert.deepEqual(birthYearBounds("2026-10-21"), { min: 1927, max: 2012 });
  assert.deepEqual(clampBirthParts({ d: 31, m: 2, y: 2030 }, "2026-10-21"), { d: 29, m: 2, y: 2012 });
  assert.deepEqual(clampBirthParts({ d: 0, m: 13, y: 1800 }, "2026-10-21"), { d: 1, m: 12, y: 1927 });
  assert.equal(birthKeyFromParts({ d: 4, m: 3, y: 1999 }), "1999-03-04");
  assert.deepEqual(birthPartsFromKey("1999-03-04"), { d: 4, m: 3, y: 1999 });
  assert.equal(birthPartsFromKey("04.03.1999"), null);
});

test("doğum günü yıl aralığı upsert_nutrition_profile sınırına sığar: (bugün − 100 yıl, bugün − 13 yıl]", () => {
  for (const today of ["2026-01-01", "2026-10-21", "2026-12-31"]) {
    const { min, max } = birthYearBounds(today);
    const year = Number(today.slice(0, 4));
    const upper = `${year - 13}${today.slice(4)}`;
    const lower = `${year - 100}${today.slice(4)}`;
    assert.ok(`${max}-12-31` <= upper, `${today}: en geç doğum ${max}-12-31`);
    assert.ok(`${min}-01-01` > lower, `${today}: en erken doğum ${min}-01-01`);
  }
});

test("doğum günü çarkı kayıtlı tarih yoksa 'seçilmedi' açılır; varsayılan yaş seçim sayılmaz", () => {
  // Kayıt yok: çark varsayılan tarihte ama seçilmemiş ("Devam" kapalı kalır).
  assert.deepEqual(initialBirthSelection(null, "2026-10-21"), { parts: { d: 1, m: 1, y: 2000 }, chosen: false });
  assert.equal(initialBirthSelection(undefined, "2026-10-21").chosen, false);
  assert.equal(initialBirthSelection("bozuk", "2026-10-21").chosen, false);
  // Kayıtlı tarih (profil düzenleme, beslenme profili): o tarih seçilmiş açılır.
  assert.deepEqual(initialBirthSelection("1994-07-15", "2026-10-21"), { parts: { d: 15, m: 7, y: 1994 }, chosen: true });
  // Aralık dışı kayıt çark sınırına çekilir, seçim korunur.
  assert.deepEqual(initialBirthSelection("2020-03-04", "2026-10-21"), { parts: { d: 4, m: 3, y: 2012 }, chosen: true });
});

test("29 Şubat doğumlular artık olmayan yılda 28 Şubat'ta kutlanır", () => {
  assert.equal(isBirthdayOn({ d: 29, m: 2, y: 1996 }, "2026-02-28"), true);
  assert.equal(isBirthdayOn({ d: 29, m: 2, y: 1996 }, "2028-02-28"), false);
  assert.equal(isBirthdayOn({ d: 29, m: 2, y: 1996 }, "2028-02-29"), true);
  assert.equal(isBirthdayOn({ d: 21, m: 10, y: 1995 }, "2026-10-21"), true);
  assert.equal(isBirthdayOn({ d: 22, m: 10, y: 1995 }, "2026-10-21"), false);
});

test("sayaç animasyonu ilerlemesi 0–1 aralığında kalır (taşma yok)", () => {
  assert.equal(countUpProgress(-50, 1200), 0);
  assert.equal(countUpProgress(0, 1200), 0);
  assert.equal(countUpProgress(1200, 1200), 1);
  assert.equal(countUpProgress(5000, 1200), 1);
  assert.equal(countUpProgress(10, 0), 1);
  const mid = countUpProgress(600, 1200);
  assert.ok(mid > 0.5 && mid < 1);
});

test("cetveller: değer sınırları ve okuma çizgisi hizası", () => {
  assert.equal(clampHeightCm(120), HEIGHT_MIN_CM);
  assert.equal(clampHeightCm(250), HEIGHT_MAX_CM);
  assert.equal(clampHeightCm(172.4), 172);
  assert.equal(clampWeightDg(100), 400);
  assert.equal(clampWeightDg(2000), 1600);
  // Seçili boy çizgisi (cetvelde (210 − boy) × 6 px) kaydırmadan sonra okuma çizgisine denk gelir.
  for (const cm of [140, 165, 178, 210]) {
    assert.equal(heightRulerOffset(cm) + (HEIGHT_MAX_CM - cm) * 6, heightReadLine(cm));
  }
  // Kısa ekranda boy kutusu küçülür (280 / 224 px): cetvel ölçeği aynı, okuma çizgisi yine seçili değerde ve kutunun içinde.
  assert.equal(heightReadLine(178, HEIGHT_BOX_PX), heightReadLine(178));
  for (const box of [HEIGHT_BOX_PX, 280, 224]) {
    for (const cm of [140, 165, 178, 210]) {
      assert.equal(heightRulerOffset(cm, box) + (HEIGHT_MAX_CM - cm) * 6, heightReadLine(cm, box));
    }
    assert.ok(heightReadLine(HEIGHT_MAX_CM, box) >= 0, `${box}: en uzun boyda çizgi kutunun içinde`);
    assert.ok(heightReadLine(HEIGHT_MIN_CM, box) < box / 2, `${box}: en kısa boyda çizgi figürün başında (kutunun üst yarısı)`);
    assert.equal(heightBoxZoom(box), box / HEIGHT_BOX_PX);
  }
  // Seçili kilo cetvelin ortasındaki ibrededir (14 px/kg, 40 kg'dan başlar).
  assert.ok(Math.abs(weightRulerOffset(784, 350) + (78.4 - 40) * 14 - 175) <= 0.5);
});
