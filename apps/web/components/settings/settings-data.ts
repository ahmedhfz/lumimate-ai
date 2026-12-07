import { onboardingLabels } from "@lumimate/shared";
import type { PreferenceKey } from "@/lib/onboarding/intro-copy";

// Ayarlar ekranının sabitleri ve küçük biçimlendiricileri (veri çağrısı yok).

export type SettingsTab = "general" | "ai";
export type { PreferenceKey };

/** `?tab=` eşlemesi: eski değerler (profile/experience/privacy) Genel'e, ai-memory (sohbetteki "Yönet") AI'ya açılır. */
export function normalizeSettingsTab(value: string | null): SettingsTab {
  return value === "ai-memory" || value === "ai" ? "ai" : "general";
}

/** AI sekmesinin URL değeri: sohbetteki "Bellek güncellendi · Yönet" bağlantısıyla aynı (e2e sözleşmesi). */
export const aiTabQueryValue = "ai-memory";

type PreferenceDef = { key: PreferenceKey; label: string };

/**
 * AI tercihleri satırları (prototip sırası ve satır etiketleri). Soru, seçenekler ve açıklamalar sayfa tanıtımlarıyla
 * ortaktır: `CHOICES` (lib/onboarding/intro-copy.ts).
 */
export const preferenceDefs: readonly PreferenceDef[] = [
  { key: "aiTone", label: "AI tonu" },
  { key: "mainStruggle", label: "Ana zorlanma" },
  { key: "planningStyle", label: "Planlama" },
  { key: "motivationDriver", label: "Motivasyon" },
  { key: "proactivityLevel", label: "Proaktiflik" },
  { key: "supportStyle", label: "Destek biçimi" },
];

export function preferenceDef(key: PreferenceKey): PreferenceDef {
  return preferenceDefs.find((def) => def.key === key) ?? preferenceDefs[0];
}

export function preferenceOptionLabel(key: PreferenceKey, option: string): string {
  const labels = onboardingLabels[key] as Record<string, string>;
  return labels[option] ?? option;
}

/** Ad Soyad: baştaki/sondaki boşluk atılır, ara boşluklar teke iner. */
export function normalizeDisplayName(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

export const displayNameMaxLength = 60;
