"use client";

import { useEffect, useSyncExternalStore } from "react";

// Görünüm ayarları tarayıcıda (localStorage "lumimate:settings") tutulur; DB'ye taşınmadı.
// SettingsApplier bunları <html> data özniteliklerine yazar, CSS token'ları buna göre değişir:
//   data-appearance="Aydınlık|Karanlık" (Sistem → prefers-color-scheme, canlı izlenir), data-density="Rahat|Dengeli|Kompakt",
//   data-reduce-transparency (cam düz zemin), data-reduce-motion (animasyonlar kısılır).
// İlk boyamadan önceki karşılığı root layout'un satır içi betiğidir (lib/pre-paint-script.ts); davranış değişirse ikisi
// birlikte güncellenir.

export type AppearanceMode = "Aydınlık" | "Karanlık" | "Sistem";
export type DensityMode = "Rahat" | "Dengeli" | "Kompakt";

export type AppSettings = {
  appearanceMode: AppearanceMode;
  density: DensityMode;
  reduceTransparency: boolean;
  reduceMotion: boolean;
};

/** Depoda başka anahtarlar da olabilir (ör. eski bildirim tercihleri); yazarken korunur. */
type StoredSettings = Partial<Record<keyof AppSettings, unknown>> & Record<string, unknown>;

export const settingsStorageKey = "lumimate:settings";
export const settingsChangedEvent = "lumimate:settings-changed";
const systemThemeQuery = "(prefers-color-scheme: dark)";

// Görünüm varsayılanı "Sistem": kayıtlı tercih yokken (yeni kullanıcı) cihazın açık/koyu teması izlenir. Kullanıcının
// açıkça seçtiği Aydınlık/Karanlık depoda durduğu için korunur.
export const defaultAppSettings: AppSettings = {
  appearanceMode: "Sistem",
  density: "Dengeli",
  reduceTransparency: false,
  reduceMotion: false,
};

function readStored(): StoredSettings {
  try {
    const raw = window.localStorage.getItem(settingsStorageKey);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return typeof parsed === "object" && parsed !== null ? (parsed as StoredSettings) : {};
  } catch {
    return {};
  }
}

function normalizeSettings(stored: StoredSettings): AppSettings {
  const appearanceMode: AppearanceMode =
    stored.appearanceMode === "Aydınlık" || stored.appearanceMode === "Karanlık" || stored.appearanceMode === "Sistem"
      ? stored.appearanceMode
      : defaultAppSettings.appearanceMode;
  const density: DensityMode =
    stored.density === "Rahat" || stored.density === "Kompakt" ? stored.density : "Dengeli";

  return {
    appearanceMode,
    density,
    reduceTransparency: stored.reduceTransparency === true,
    reduceMotion: stored.reduceMotion === true,
  };
}

/** Geçerli ayarlar (sunucuda varsayılanlar). */
export function readAppSettings(): AppSettings {
  if (typeof window === "undefined") return defaultAppSettings;
  return normalizeSettings(readStored());
}

/** Ayarları birleştirerek yazar ve uygular (diğer anahtarlar korunur). */
export function writeAppSettings(patch: Partial<AppSettings>) {
  try {
    window.localStorage.setItem(settingsStorageKey, JSON.stringify({ ...readStored(), ...patch }));
  } catch {
    // Depolama kapalıysa (gizli pencere) ayar yalnız bu oturumda uygulanamaz; sessizce geç.
  }
  window.dispatchEvent(new Event(settingsChangedEvent));
}

/** "Görünümü varsayılana döndür": görünüm ayarlarını varsayılana (görünüm: Sistem) döndürür. */
export function resetAppSettings() {
  writeAppSettings(defaultAppSettings);
}

function subscribe(onChange: () => void) {
  const handleStorage = (event: StorageEvent) => {
    if (event.key === settingsStorageKey) onChange();
  };
  window.addEventListener("storage", handleStorage);
  window.addEventListener(settingsChangedEvent, onChange);
  return () => {
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener(settingsChangedEvent, onChange);
  };
}

let cachedRaw: string | null | undefined;
let cachedSettings: AppSettings = defaultAppSettings;

function getSnapshot(): AppSettings {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(settingsStorageKey);
  } catch {
    raw = null;
  }
  // useSyncExternalStore aynı içerik için aynı nesneyi bekler.
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedSettings = normalizeSettings(readStored());
  }
  return cachedSettings;
}

function getServerSnapshot(): AppSettings {
  return defaultAppSettings;
}

/** Ayarlar ekranı için: güncel görünüm ayarları (değişince yeniden render). */
export function useAppSettings(): AppSettings {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

function setFlag(root: HTMLElement, key: "reduceTransparency" | "reduceMotion", on: boolean) {
  if (on) root.dataset[key] = "true";
  else delete root.dataset[key];
}

function applySettings() {
  const settings = readAppSettings();
  const systemIsDark = window.matchMedia(systemThemeQuery).matches;
  const effectiveAppearance =
    settings.appearanceMode === "Sistem" ? (systemIsDark ? "Karanlık" : "Aydınlık") : settings.appearanceMode;
  const root = document.documentElement;

  root.dataset.appearance = effectiveAppearance;
  root.dataset.density = settings.density;
  setFlag(root, "reduceTransparency", settings.reduceTransparency);
  setFlag(root, "reduceMotion", settings.reduceMotion);
}

export function SettingsApplier() {
  useEffect(() => {
    applySettings();

    const unsubscribe = subscribe(applySettings);
    const mediaQuery = window.matchMedia(systemThemeQuery);
    // Eski Safari (<14) MediaQueryList.addEventListener desteklemez.
    if (mediaQuery.addEventListener) mediaQuery.addEventListener("change", applySettings);
    else mediaQuery.addListener(applySettings);

    return () => {
      unsubscribe();
      if (mediaQuery.removeEventListener) mediaQuery.removeEventListener("change", applySettings);
      else mediaQuery.removeListener(applySettings);
      // Dashboard dışına client-side geçişte (ör. çıkış) tema auth sayfalarına sızmasın.
      const root = document.documentElement;
      delete root.dataset.appearance;
      delete root.dataset.density;
      delete root.dataset.reduceTransparency;
      delete root.dataset.reduceMotion;
    };
  }, []);

  return null;
}
