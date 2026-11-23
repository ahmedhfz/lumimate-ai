// Metindeki e-posta adresleri için tercih edilen satır kırma yerleri (saf, birim testli). Uzun bir Google hesabı adresi
// dar ekranda yalnız `overflow-wrap: anywhere` ile bölünürse kırılma rastgele bir harfe düşer ("…@gma" / "il.com",
// "…gmail.co" / "m"). Burada adres "@"ten sonra ve yerel kısımdaki noktalardan önce parçalanır; çizen bileşen ardışık
// parçalar arasına <wbr> koyar (kopyalanan metne ve ekran okuyucuya girmez). Alan adı bütün kalır (genelde kısadır;
// tire zaten kırma yeridir). Yine de sığmayan parçayı CSS'teki `overflow-wrap: anywhere` böler.

const EMAIL = /[^\s@]+@[^\s@]+/g;

/**
 * Metni, aralarına kırma fırsatı (<wbr>) konacak parçalara böler. Parçalar birleştirilince metnin kendisidir; e-posta
 * yoksa tek parça döner.
 */
export function emailBreakSegments(text: string): string[] {
  const segments: string[] = [];
  let current = "";
  let last = 0;
  for (const match of text.matchAll(EMAIL)) {
    const index = match.index ?? 0;
    const email = match[0];
    const at = email.indexOf("@");
    // "a.b.c" → ["a", ".b", ".c"]: nokta yeni satırın başında kalır (adreslerde alışılmış kırma).
    const localParts = email.slice(0, at).split(/(?=\.)/);
    current += text.slice(last, index) + localParts[0];
    for (const part of localParts.slice(1)) {
      segments.push(current);
      current = part;
    }
    segments.push(`${current}@`);
    current = email.slice(at + 1);
    last = index + email.length;
  }
  segments.push(current + text.slice(last));
  return segments;
}
