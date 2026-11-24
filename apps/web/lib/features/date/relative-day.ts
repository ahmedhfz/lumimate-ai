// Göreli gün ("Bugün", "Yarın", "Dün") ile tarihin tek satırdaki yazımı: "Yarın · 24 Kasım Salı". Ayraç uygulamanın
// bilgi ayracıdır (" · "; "17 görev · 5 tamamlandı", "Dün · 14:00 · Ev", "Geçen hafta · 9 – 15 Kas"); virgül yalnız
// ekran okuyucu metinlerinde (duraklama için) kullanılır. Ayraçtan önceki boşluk bölünmez: dar ekranda satır ayraçtan
// sonra kırılır, alt satır "·" ile başlamaz. Bağımlılıksızdır: Node'da doğrudan çalışan saf modeller (İlerleme,
// Beslenme) de göreli yoldan içe aktarır.

const NBSP = String.fromCharCode(0xa0);

/** "Yarın · 24 Kasım Salı": göreli gün önde, tarih ortak tam biçimde (`longDateLabel`). */
export function withRelativeDay(relative: string, dateLabel: string): string {
  return `${relative}${NBSP}· ${dateLabel}`;
}
