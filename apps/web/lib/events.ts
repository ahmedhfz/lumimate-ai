export const PROFILE_CHANGED_EVENT = "lumimate-ai:profile-changed";

/** Beslenme verisi başka bir yerden değişti (ör. asistan su/öğün yazdı ya da geri aldı); açık beslenme ekranı yeniden okur. */
export const NUTRITION_CHANGED_EVENT = "lumimate-ai:nutrition-changed";

/**
 * Google Takvim etkinlikleri ya da gösterim ayarı değişti (asistan etkinlik ekledi/değiştirdi/sildi ya da geri aldı;
 * Ayarlar'da takvim seçimi değişti, bağlantı kuruldu ya da kesildi). Plan ve Bugün'ün etkinlik katmanı
 * (`lib/features/calendar/use-calendar-events.ts`) beklemeden yeniden okur.
 */
export const CALENDAR_CHANGED_EVENT = "lumimate-ai:calendar-changed";

/**
 * Lumi'nin bellek belgesi değişti (sohbette "Bellek güncellendi", geri al, Ayarlar'da düzenleme/geri yükleme/aç-kapa).
 * Asistan yan paneli, İlerleme'deki "Senden öğrenilenler" ve Ayarlar'daki bellek yeniden okunur.
 */
export const MEMORY_CHANGED_EVENT = "lumimate-ai:memory-changed";
