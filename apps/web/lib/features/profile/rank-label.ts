// Rank metinleri için saf yardımcılar (Bugün ve İlerleme aynı yazımı kullanır). Yalnız saf fonksiyonlar; birim testleri
// dosyayı Node ile doğrudan çalıştırır. Kesme işareti prototipteki (P3 xpToNextLabel) gibi düz ': "Rank 7'ye 160 XP".

const numberFormat = new Intl.NumberFormat("tr-TR");

// Sayının okunuşuna göre yönelme eki: birler (bir'e, iki'ye, altı'ya, dokuz'a), onlar (on'a, yirmi'ye, elli'ye ...).
const BY_DIGIT = ["", "e", "ye", "e", "e", "e", "ya", "ye", "e", "a"];
const BY_TENS = ["", "a", "ye", "a", "a", "ye", "a", "e", "e", "a"];

/** Türkçe yönelme eki (sayının okunuşuna göre): 7 → "ye", 6 → "ya", 10 → "a", 1 → "e", 100 → "e". */
export function numberDativeSuffix(value: number) {
  const n = Math.abs(Math.trunc(value));
  if (n === 0) return "a"; // sıfır
  const lastDigit = n % 10;
  if (lastDigit !== 0) return BY_DIGIT[lastDigit];
  if (n % 100 === 0) return "e"; // yüz, bin
  return BY_TENS[(n % 100) / 10];
}

/** "Rank 7" → "Rank 7'ye"; sayıyla bitmeyen adlarda "… seviyesine". */
export function rankDative(name: string) {
  const match = name.match(/(\d+)\s*$/);
  return match ? `${name}'${numberDativeSuffix(Number(match[1]))}` : `${name} seviyesine`;
}

/** "Rank 7'ye 160 XP" (P3 xpToNextLabel); sonraki rank yoksa "En yüksek rank". */
export function nextRankLabel(nextRankName: string | null | undefined, remainingXp: number | null | undefined) {
  if (!nextRankName || remainingXp === null || remainingXp === undefined) return "En yüksek rank";
  return `${rankDative(nextRankName)} ${numberFormat.format(Math.max(0, remainingXp))} XP`;
}
