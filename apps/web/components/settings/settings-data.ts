import { onboardingLabels } from "@lumimate/shared";
import type { UserMemoryType } from "@/lib/ai/memory-builder";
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

type MemoryTypeOption = { value: UserMemoryType; label: string; bg: string; fg: string };

/**
 * Bellek türleri ve etiket renkleri (prototip P2 tagC; token karşılıkları). Sıra ekleme panelindeki tür seçimidir; ilk
 * seçenek varsayılandır: en genel tür "Tercih" (yeni bilgi fark edilmeden "İletişim tarzı" olarak kaydedilmesin).
 */
export const memoryTypeOptions: readonly MemoryTypeOption[] = [
  { value: "preference", label: "Tercih", bg: "var(--pri-soft)", fg: "var(--pri-text)" },
  { value: "communication_style", label: "İletişim tarzı", bg: "var(--help-soft)", fg: "var(--help-text)" },
  { value: "constraint", label: "Kısıt", bg: "var(--warn-soft)", fg: "var(--warn-text)" },
  { value: "behavior_pattern", label: "Davranış", bg: "var(--rose-soft)", fg: "var(--rose-text)" },
  { value: "long_term_goal", label: "Uzun vadeli hedef", bg: "var(--ok-soft)", fg: "var(--ok-text)" },
];

export const defaultMemoryType: UserMemoryType = "preference";

export function memoryTypeOption(type: UserMemoryType): MemoryTypeOption {
  return (
    memoryTypeOptions.find((option) => option.value === type) ??
    memoryTypeOptions.find((option) => option.value === defaultMemoryType) ??
    memoryTypeOptions[0]
  );
}

/** Sunucu sınırı (lib/ai/memory-service.ts MAX_MEMORY_CONTENT_LENGTH). */
export const memoryMaxLength = 300;

/** Ad Soyad: baştaki/sondaki boşluk atılır, ara boşluklar teke iner. */
export function normalizeDisplayName(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

export const displayNameMaxLength = 60;
