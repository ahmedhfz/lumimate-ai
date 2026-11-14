// Kendiliğinden büyüyen metin alanları: büyümeyi CSS yapar (field-sizing: content), en az/en çok yükseklik alanın
// kendi CSS'indedir (min/max-block-size ya da min-h/max-h). Her tuşta zorunlu yerleşim ölçümü olmaz, genişlik değişince
// de alan kendiliğinden uyar. field-sizing desteklemeyen tarayıcıda (Safari < 26.2, Firefox < 152) aşağıdaki ölçüm
// yedek olarak çalışır.

let fieldSizingSupported: boolean | undefined;

// field-sizing desteği bir kez sorulur. Yalnız effect içinden çağrılır (sunucuda çalışmaz); CSS nesnesi olmayan
// ortamda yedek ölçüm devreye girer.
function supportsFieldSizing() {
  fieldSizingSupported ??= typeof CSS !== "undefined" && CSS.supports("field-sizing", "content");
  return fieldSizingSupported;
}

// Yedek ölçüm: alanın yüksekliği içeriğe göre yazılır; CSS'teki en az/en çok yükseklik bunu sınırlar (sınırlar tek
// yerde kalır, kırılım noktasına göre değişse de). İçerik en çok yüksekliği aşınca alanın içinde kayar. Ölçüm kaydırma
// çubuğu kapalıyken yapılır: görünen çubuk (masaüstü) satırı daraltıp fazladan boş satır ölçtürmesin. Destek varken
// hiçbir şey yazılmaz (satır içi height/overflow field-sizing'i ezerdi). İçerik ya da genişlik değişince layout
// effect'ten çağrılır.
export function fitTextareaFallback(field: HTMLTextAreaElement) {
  if (supportsFieldSizing()) return;
  field.style.overflowY = "hidden";
  field.style.height = "auto";
  field.style.height = `${field.scrollHeight}px`;
  if (field.scrollHeight > field.clientHeight) field.style.overflowY = "auto";
}
