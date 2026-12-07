import assert from "node:assert/strict";
import test from "node:test";
import { registerRouteHooks } from "./helpers/route-hooks.mjs";

// Hızlı ekleme: Türkçe tarih/saat ayrıştırıcısı (lib/features/tasks/quick-parse.ts), formun ifade uygulama kuralları
// (components/tasks/quick-add.ts), erteleme seçenekleri ve varsayılan saat. Saf fonksiyonlar; tarih sabit verilir.
registerRouteHooks();

const { parseQuickTask, stripQuickTokens, normalizeQuickText } = await import("../../lib/features/tasks/quick-parse.ts");
const { createFormState, dismissQuickToken, effectiveTitle, appliedTokens, moveStartTime, withTitle } = await import(
  "../../components/tasks/quick-add.ts"
);
const { postponeOptions, nextWeekKey, nextWeekendKey } = await import("../../lib/features/tasks/postpone.ts");
const { defaultTaskTimes } = await import("../../components/tasks/task-visuals.ts");

// 2 Kasım 2026 pazartesi.
const MON = "2026-11-02";

function parse(text, today = MON) {
  const result = parseQuickTask(text, today);
  const tokens = [result.date, result.time].filter(Boolean);
  return {
    date: result.date?.dateKey ?? null,
    dateText: result.date?.text ?? null,
    time: result.time ? result.time.startTime + (result.time.endTime ? `-${result.time.endTime}` : "") : null,
    timeText: result.time?.text ?? null,
    title: stripQuickTokens(text, tokens),
  };
}

// --- Örnek cümleler -------------------------------------------------------------------------------------------------

test("ayrıştırıcı: görevdeki örnekler", () => {
  assert.deepEqual(parse("yarın 9'da dişçi"), {
    date: "2026-11-03",
    dateText: "yarın",
    time: "09:00",
    timeText: "9'da",
    title: "dişçi",
  });
  assert.deepEqual(parse("cuma 14:30 toplantı"), {
    date: "2026-11-06",
    dateText: "cuma",
    time: "14:30",
    timeText: "14:30",
    title: "toplantı",
  });
  assert.deepEqual(parse("bugün akşam spor"), {
    date: MON,
    dateText: "bugün",
    time: "19:00",
    timeText: "akşam",
    title: "spor",
  });
});

test("ayrıştırıcı: büyük harf, aksansız yazım ve tipografik kesme işareti", () => {
  assert.equal(parse("Yarın 9'da dişçi").title, "Dişçi", "baştaki ifade çıkınca yeni ilk harf büyür");
  assert.equal(parse("YARIN 9'DA DİŞÇİ").date, "2026-11-03");
  assert.equal(parse("yarin 9da disci").time, "09:00");
  assert.equal(parse("carsamba sunum").date, "2026-11-04");
  assert.equal(parse("Perşembe 10’da ödev").time, "10:00");
  assert.equal(normalizeQuickText("İIşĞ’").length, 5, "uzunluk korunur (aralıklar özgün metne uygulanır)");
  assert.equal(normalizeQuickText("İIşĞ’"), "iisg'");
});

// --- Tarih ----------------------------------------------------------------------------------------------------------

test("tarih: göreli günler", () => {
  assert.equal(parse("bugün fatura").date, MON);
  assert.equal(parse("bu gün fatura").date, MON);
  assert.equal(parse("yarınki toplantı").date, "2026-11-03");
  assert.equal(parse("öbür gün kargo").date, "2026-11-04");
  assert.equal(parse("yarından sonra kargo").date, "2026-11-04");
  assert.equal(parse("3 gün sonra fatura").date, "2026-11-05");
  assert.equal(parse("iki hafta sonra kontrol").date, "2026-11-16");
  assert.equal(parse("haftaya rapor").date, "2026-11-09");
});

test("tarih: haftanın günleri bugünden itibaren ilk gün; bugün o günse bugün", () => {
  assert.equal(parse("pazartesi spor").date, MON);
  assert.equal(parse("salı spor").date, "2026-11-03");
  assert.equal(parse("cumartesi piknik").date, "2026-11-07", "cumartesi 'cuma' sanılmaz");
  assert.equal(parse("pazar günü kahvaltı").date, "2026-11-08");
  assert.equal(parse("pazartesiye kadar bitir").title, "bitir");
  assert.equal(parse("cumaya kadar bitir").date, "2026-11-06");
  assert.equal(parse("cuma günü sunum").dateText, "cuma günü");
  // Cuma günü yazılınca "cuma" bugündür.
  assert.equal(parse("cuma toplantı", "2026-11-06").date, "2026-11-06");
});

test("tarih: gelecek hafta, haftaya + gün, hafta sonu", () => {
  assert.equal(parse("gelecek hafta plan").date, "2026-11-09", "gelecek haftanın pazartesisi");
  assert.equal(parse("haftaya cuma sunum").date, "2026-11-13");
  assert.equal(parse("gelecek salı diş").date, "2026-11-10");
  // Perşembe yazılan "haftaya salı" gelecek takvim haftasının salısıdır.
  assert.equal(parse("haftaya salı diş", "2026-11-05").date, "2026-11-10");
  assert.equal(parse("hafta sonu temizlik").date, "2026-11-07");
  assert.equal(parse("hafta sonu temizlik", "2026-11-07").date, "2026-11-07", "cumartesi: bugün");
  assert.equal(parse("haftasonu temizlik", "2026-11-08").date, "2026-11-08", "pazar: bugün");
});

test("tarih: ay adıyla ve sayıyla yazılan günler", () => {
  assert.equal(parse("5 kasım vergi").date, "2026-11-05");
  assert.equal(parse("15 kasımda kongre").date, "2026-11-15");
  assert.equal(parse("1 kasım fatura").date, "2027-11-01", "geçmiş gün gelecek yıla gider");
  assert.equal(parse("1 ocak tatil").date, "2027-01-01");
  assert.equal(parse("5 kasım 2027 vergi").date, "2027-11-05");
  assert.equal(parse("30 şubat parti").date, null, "geçersiz gün");
  assert.equal(parse("5/11 doktor").date, "2026-11-05");
  assert.equal(parse("05.11.2026 doktor").date, "2026-11-05");
  assert.equal(parse("5.11.27 doktor").date, "2027-11-05");
});

// --- Saat -----------------------------------------------------------------------------------------------------------

test("saat: rakamla yazılan saatler", () => {
  assert.equal(parse("toplantı 14:30").time, "14:30");
  assert.equal(parse("14.30'da toplantı").time, "14:30");
  assert.equal(parse("9:05 ilaç").time, "09:05");
  assert.equal(parse("saat 9 koşu").time, "09:00");
  assert.equal(parse("saat 14:15'te ders").time, "14:15");
  assert.equal(parse("10'da görüşme").time, "10:00");
  assert.equal(parse("23'te uyu").time, "23:00");
  assert.equal(parse("toplantı 14:00-15:30").time, "14:00-15:30");
  assert.equal(parse("ders 9.00–10.30").time, "09:00-10:30");
});

test("saat: gece yarısını geçen aralık bütün olarak alınır, bitiş 23:59'da kalır (bitiş başlangıçtan önce olamaz)", () => {
  assert.deepEqual(parse("nöbet 22:00-01:00"), {
    date: null,
    dateText: null,
    time: "22:00-23:59",
    timeText: "22:00-01:00",
    title: "nöbet",
  });
  assert.equal(parse("23.30–00.15 yayın").title, "yayın");
  // Başlangıç ve bitiş aynıysa yalnız başlangıç uygulanır; ifade yine addan çıkar.
  assert.equal(parse("toplantı 14:00-14:00").time, "14:00");
  assert.equal(parse("toplantı 14:00-14:00").title, "toplantı");
});

test("saat: tek haneli 1–6 öğleden sonra sayılır, başında sıfır ya da gün bölümü varsa olduğu gibi", () => {
  assert.equal(parse("3'te kuaför").time, "15:00");
  assert.equal(parse("saat 5 çay").time, "17:00");
  assert.equal(parse("4:30 toplantı").time, "16:30");
  assert.equal(parse("04:30 uçak").time, "04:30");
  assert.equal(parse("7'de koşu").time, "07:00");
  assert.equal(parse("sabah 6'da kalk").time, "06:00");
});

test("saat: gün bölümüyle", () => {
  assert.equal(parse("akşam 7'de sinema").time, "19:00");
  assert.equal(parse("akşam 8:30 yemek").time, "20:30");
  assert.equal(parse("gece 11 ilaç").time, "23:00");
  assert.equal(parse("gece 1 nöbet").time, "01:00");
  assert.equal(parse("öğleden sonra 3'te ders").time, "15:00");
  assert.equal(parse("öğle 1'de yemek").time, "13:00");
  assert.equal(parse("bu akşam film").time, "19:00");
  assert.equal(parse("bu sabah koşu").time, "09:00");
  assert.equal(parse("yarın sabah koşu").time, "09:00");
  assert.equal(parse("cuma akşamı parti").time, "19:00");
  assert.equal(parse("yarın öğleden sonra ders").time, "15:00");
  assert.equal(parse("yarın gece ilaç").time, "22:00");
  assert.equal(parse("yarın gece nöbeti").time, null, "\"gece nöbeti\" görev adıdır");
});

test("saat: ilk ifade alınır, diğerleri adda kalır", () => {
  const result = parse("yarın 9'da dişçi, 14:00'te kontrol");
  assert.equal(result.time, "09:00");
  assert.equal(result.title, "dişçi, 14:00'te kontrol");
});

// --- Yanlış pozitifler -------------------------------------------------------------------------------------------------

test("ayrıştırılmayanlar: görev adının parçası olan kelimeler", () => {
  for (const text of [
    "Akşam yemeği hazırla",
    "sabah yürüyüşü",
    "gece yarısı yedekle",
    "cuma namazı",
    "pazara git",
    "pazardan sebze al",
    "salı pazarı",
    "2 kas grubu çalış",
    "10 ara ver",
    "Ekmek 2.50 TL",
    "1.25 kg un",
    "12.11 raporu",
    "Bölüm 3 oku",
    "2023'te başlayan proje",
    "yarındaki iş",
  ]) {
    const result = parse(text);
    assert.deepEqual([result.date, result.time], [null, null], text);
    assert.equal(result.title, text);
  }
  // Gün bölümü tek başına yalnız tarihin hemen ardından saat sayılır.
  assert.equal(parse("yarın akşam yemeği").time, null);
  assert.equal(parse("yarın akşam yemeği").title, "akşam yemeği");
  assert.equal(parse("akşam koşusu yarın").time, null);
});

test("noktalı ifade ek alınca belirsizlikten çıkar", () => {
  assert.equal(parse("10.10'da görüşme").time, "10:10");
  assert.equal(parse("10.10 görüşme").time, null);
});

// --- Bağlantılar (paylaşılan başlık) ----------------------------------------------------------------------------------

test("bağlantının içi ayrıştırılmaz: tarih benzeri yol, ?t=14:30, # ve www", () => {
  for (const text of [
    "Tarif https://site.com/2026/11/05/haber?t=14:30",
    "Video https://youtu.be/abc?t=14:30",
    "Plan https://example.com/takvim#cuma-14:00",
    "Haber https://example.com/2026/11/05/yarin-aksam-9da",
    "https://example.com/5/11/2026",
    "Oku www.site.com/12/11/haber/saat-9",
    "HTTPS://SITE.COM/5.11.2026/14.30",
    "Toplantı notu http://intranet/2026-11-05/14:30-15:30-kayit",
  ]) {
    const result = parse(text);
    assert.deepEqual([result.date, result.time], [null, null], text);
    assert.equal(result.title, text, "bağlantı ve başlık olduğu gibi kalır");
  }
});

test("bağlantı + gerçek tarih/saat: bağlantı dışı ayrıştırılır, bağlantı başlıkta aynen kalır", () => {
  assert.deepEqual(parse("Yarın 14:30 toplantı https://meet.example.com/abc-2026-11-05?t=09:00"), {
    date: "2026-11-03",
    dateText: "Yarın",
    time: "14:30",
    timeText: "14:30",
    title: "Toplantı https://meet.example.com/abc-2026-11-05?t=09:00",
  });
  // Bağlantıdan sonra gelen ifade de bulunur.
  assert.deepEqual(parse("https://example.com/5/11 cuma 9'da oku"), {
    date: "2026-11-06",
    dateText: "cuma",
    time: "09:00",
    timeText: "9'da",
    title: "https://example.com/5/11 oku",
  });
});

test("parantezli ve birden çok bağlantı: yalnız bağlantı dışındaki ifade alınır", () => {
  assert.deepEqual(parse("Makale (https://tr.wikipedia.org/wiki/Ankara_(il)#5/11) yarın 9'da"), {
    date: "2026-11-03",
    dateText: "yarın",
    time: "09:00",
    timeText: "9'da",
    title: "Makale (https://tr.wikipedia.org/wiki/Ankara_(il)#5/11)",
  });
  assert.deepEqual(parse("https://a.com/5/11 ve https://b.com/?saat=10:30 cuma 14:30 toplantı"), {
    date: "2026-11-06",
    dateText: "cuma",
    time: "14:30",
    timeText: "14:30",
    title: "https://a.com/5/11 ve https://b.com/?saat=10:30 toplantı",
  });
});

test("bağlantı tarih ile gün bölümünü bitiştirmez; kelime içindeki 'www.' bağlantı sayılmaz", () => {
  // "yarın akşam" bitişikken saat; araya bağlantı girince gün bölümü tek başına kalır.
  assert.equal(parse("yarın https://x.com/a akşam").time, null);
  assert.equal(parse("yarın https://x.com/a akşam").date, "2026-11-03");
  // Bağlantı olmayan "https" sözcüğü ve kelime içindeki "www." metindir.
  assert.equal(parse("https ayarını kontrol et yarın").date, "2026-11-03");
  assert.equal(parse("awww.5/11 doktor").date, "2026-11-05");
});

test("form: paylaşılan başlığı düzenlemek tarih/saat uygulamaz, bağlantı kaydedilen adda bozulmaz", () => {
  const shared = "Tarif https://site.com/2026/11/05/haber?t=14:30";
  let state = createFormState(formValues({ title: shared }));
  for (const suffix of [" ", " d", " de", " dene"]) state = withTitle(state, `${shared}${suffix}`, MON);
  assert.equal(state.values.dueDate, MON);
  assert.deepEqual([state.values.startTime, state.values.endTime], ["18:00", "19:00"]);
  assert.deepEqual(appliedTokens(state, MON), []);
  assert.equal(effectiveTitle(state, MON), `${shared} dene`);
});

// --- Metinden çıkarma ----------------------------------------------------------------------------------------------------

test("stripQuickTokens boşlukları ve uçta kalan noktalamayı toparlar", () => {
  assert.equal(parse("Toplantı, yarın 14:00").title, "Toplantı");
  assert.equal(parse("dişçi - yarın").title, "dişçi");
  assert.equal(parse("ara  yarın   9'da   dişçiyi").title, "ara dişçiyi");
  assert.equal(stripQuickTokens("metin", []), "metin");
});

test("boş metin ve geçersiz bugün", () => {
  assert.deepEqual(parseQuickTask("", MON), { date: null, time: null });
  assert.deepEqual(parseQuickTask("yarın", "dün"), { date: null, time: null });
});

// --- Form durumu --------------------------------------------------------------------------------------------------------

function formValues(overrides = {}) {
  return {
    title: "",
    description: "",
    category: "İş",
    color: "blue",
    priority: "medium",
    dueDate: MON,
    startTime: "18:00",
    endTime: "19:00",
    ...overrides,
  };
}

function typeTitle(text, state = createFormState(formValues())) {
  // Kullanıcı harf harf yazar: her ara değer forma uygulanır.
  let current = state;
  for (let index = 1; index <= text.length; index += 1) current = withTitle(current, text.slice(0, index), MON);
  return current;
}

test("form: yazarken ifade bir kez uygulanır, süre korunur ve kaydedilecek ad ifadesizdir", () => {
  const state = typeTitle("yarın 9'da dişçi");
  assert.equal(state.values.dueDate, "2026-11-03");
  assert.equal(state.values.startTime, "09:00");
  assert.equal(state.values.endTime, "10:00", "18:00–19:00 süresi (1 saat) korunur");
  assert.equal(state.values.title, "yarın 9'da dişçi", "alan yazılanı gösterir");
  assert.equal(effectiveTitle(state, MON), "dişçi");
  assert.deepEqual(
    appliedTokens(state, MON).map((token) => token.text),
    ["yarın", "9'da"],
  );
});

test("form: ifade silinince değer eski hâline döner", () => {
  const typed = typeTitle("yarın dişçi");
  assert.equal(typed.values.dueDate, "2026-11-03");
  const erased = withTitle(typed, "dişçi", MON);
  assert.equal(erased.values.dueDate, MON);
  assert.equal(erased.date, null);
});

test("form: çipten geri alınca değer döner, ifade adda kalır ve yeniden uygulanmaz", () => {
  const typed = typeTitle("cuma 14:30 toplantı");
  const withoutTime = dismissQuickToken(typed, "time");
  assert.equal(withoutTime.values.startTime, "18:00");
  assert.equal(withoutTime.values.endTime, "19:00");
  assert.equal(effectiveTitle(withoutTime, MON), "14:30 toplantı");
  // Yazmaya devam etmek geri alınan ifadeyi yeniden uygulamaz.
  const more = withTitle(withoutTime, "cuma 14:30 toplantı odası", MON);
  assert.equal(more.values.startTime, "18:00");
  assert.equal(more.values.dueDate, "2026-11-06", "tarih hâlâ uygulanmış");
  assert.equal(effectiveTitle(more, MON), "14:30 toplantı odası");
});

test("form: uygulanan değer elle değiştiyse çipten geri almak elle seçileni korur", () => {
  const typed = typeTitle("yarın rapor");
  const manual = { ...typed, values: { ...typed.values, dueDate: "2026-11-20" } };
  const dismissed = dismissQuickToken(manual, "date");
  assert.equal(dismissed.values.dueDate, "2026-11-20");
  assert.equal(effectiveTitle(dismissed, MON), "yarın rapor");
});

test("form: farklı ifadeye geçince ilk değer hatırlanır", () => {
  let state = typeTitle("yarın rapor");
  state = withTitle(state, "cuma rapor", MON);
  assert.equal(state.values.dueDate, "2026-11-06");
  state = withTitle(state, "rapor", MON);
  assert.equal(state.values.dueDate, MON, "ilk (ifadesiz) tarih geri gelir");
});

test("form: aralık ifadesi bitişi de koyar; bitişsiz görevde süre eklenmez", () => {
  assert.equal(typeTitle("ders 14:00-15:30").values.endTime, "15:30");
  const overnight = typeTitle("nöbet 22:00-01:00");
  assert.deepEqual([overnight.values.startTime, overnight.values.endTime], ["22:00", "23:59"]);
  assert.equal(effectiveTitle(overnight, MON), "nöbet");
  const noEnd = typeTitle("9'da ilaç", createFormState(formValues({ endTime: "" })));
  assert.equal(noEnd.values.startTime, "09:00");
  assert.equal(noEnd.values.endTime, "");
});

test("moveStartTime süreyi korur ve günü aşmaz", () => {
  assert.deepEqual(moveStartTime({ startTime: "18:00", endTime: "19:30" }, "09:00"), { startTime: "09:00", endTime: "10:30" });
  assert.deepEqual(moveStartTime({ startTime: "18:00", endTime: "" }, "13:00"), { startTime: "13:00", endTime: "" });
  assert.deepEqual(moveStartTime({ startTime: "10:00", endTime: "12:00" }, "23:00"), { startTime: "23:00", endTime: "23:59" });
});

// --- Erteleme ------------------------------------------------------------------------------------------------------------

test("erteleme: bugünkü görev için yarın, hafta sonu, gelecek hafta (tarih sırasıyla)", () => {
  assert.deepEqual(
    postponeOptions(MON, MON).map((option) => [option.label, option.dateKey]),
    [
      ["Yarın", "2026-11-03"],
      ["Hafta sonu", "2026-11-07"],
      ["Gelecek hafta", "2026-11-09"],
    ],
  );
});

test("erteleme: aynı güne düşen seçenekten ilki kalır; yalnız mevcut tarihten sonrakiler", () => {
  // Cuma: hafta sonu = yarın.
  assert.deepEqual(
    postponeOptions("2026-11-06", "2026-11-06").map((option) => option.label),
    ["Yarın", "Gelecek hafta"],
  );
  // Pazar: gelecek hafta = yarın.
  assert.deepEqual(
    postponeOptions("2026-11-08", "2026-11-08").map((option) => option.label),
    ["Yarın", "Hafta sonu"],
  );
  // Gecikmiş görev de bugünden itibaren ertelenir.
  assert.equal(postponeOptions("2026-10-28", MON)[0].dateKey, "2026-11-03");
  // İleri tarihli görev: ertesi gün ve ondan sonraki seçenekler.
  assert.deepEqual(
    postponeOptions("2026-11-06", MON).map((option) => [option.label, option.dateKey]),
    [
      ["Ertesi gün", "2026-11-07"],
      ["Gelecek hafta", "2026-11-09"],
    ],
  );
  assert.deepEqual(postponeOptions("2026-12-20", MON).map((option) => option.label), ["Ertesi gün"]);
  assert.deepEqual(postponeOptions("geçersiz", MON), []);
});

test("erteleme: hafta sonu ve gelecek hafta bugünü saymaz", () => {
  assert.equal(nextWeekendKey("2026-11-07"), "2026-11-14");
  assert.equal(nextWeekKey(MON), "2026-11-09");
});

// --- Varsayılan saat -------------------------------------------------------------------------------------------------------

test("varsayılan saat: bugün için sonraki yarım saat, 1 saat süreli; diğer günler 09:00", () => {
  const at = (hh, mm) => hh * 60 + mm;
  assert.deepEqual(defaultTaskTimes(MON, MON, at(17, 10)), { startTime: "17:30", endTime: "18:30" });
  assert.deepEqual(defaultTaskTimes(MON, MON, at(17, 30)), { startTime: "18:00", endTime: "19:00" });
  assert.deepEqual(defaultTaskTimes(MON, MON, at(8, 59)), { startTime: "09:00", endTime: "10:00" });
  assert.deepEqual(defaultTaskTimes(MON, MON, at(0, 0)), { startTime: "00:30", endTime: "01:30" });
  assert.deepEqual(defaultTaskTimes("2026-11-03", MON, at(17, 10)), { startTime: "09:00", endTime: "10:00" });
});

test("varsayılan saat gece: bitiş gün sonunda (23:59) kesilir, 23:30'dan sonra 23:30–23:59 (şimdi süren görev)", () => {
  const at = (hh, mm) => hh * 60 + mm;
  assert.deepEqual(defaultTaskTimes(MON, MON, at(22, 20)), { startTime: "22:30", endTime: "23:30" });
  // Eskiden 23:45'te kesiliyordu; artık bir saat gün sonuna kadar.
  assert.deepEqual(defaultTaskTimes(MON, MON, at(22, 40)), { startTime: "23:00", endTime: "23:59" });
  assert.deepEqual(defaultTaskTimes(MON, MON, at(23, 29)), { startTime: "23:30", endTime: "23:59" });
  // Eskiden 23:30–23:45: 23:45'ten sonra eklenen görev daha kaydedilirken kaçırılmış sayılıyordu.
  for (const minute of [at(23, 30), at(23, 40), at(23, 45), at(23, 46), at(23, 59)]) {
    assert.deepEqual(defaultTaskTimes(MON, MON, minute), { startTime: "23:30", endTime: "23:59" }, String(minute));
  }
});
