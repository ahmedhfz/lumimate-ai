"use client";

import { useEffect } from "react";

type StoredSettings = {
  appearanceMode?: "Aydınlık" | "Karanlık" | "Sistem" | "Lila Soft" | "Sade";
  density?: "Rahat" | "Dengeli" | "Kompakt";
};

const settingsKey = "lumimate:settings";
const systemThemeQuery = "(prefers-color-scheme: dark)";

function normalizeAppearanceMode(value: StoredSettings["appearanceMode"]) {
  if (value === "Karanlık" || value === "Sistem") return value;
  return "Aydınlık";
}

function applySettings() {
  let settings: StoredSettings = {};

  try {
    const stored = window.localStorage.getItem(settingsKey);
    settings = stored ? (JSON.parse(stored) as StoredSettings) : {};
  } catch {
    settings = {};
  }

  const appearanceMode = normalizeAppearanceMode(settings.appearanceMode);
  const systemIsDark = window.matchMedia(systemThemeQuery).matches;
  const effectiveAppearance = appearanceMode === "Sistem" ? (systemIsDark ? "Karanlık" : "Aydınlık") : appearanceMode;

  document.documentElement.dataset.appearance = effectiveAppearance;
  document.documentElement.dataset.density = settings.density ?? "Dengeli";
  delete document.documentElement.dataset.reduceMotion;
}

export function SettingsApplier() {
  useEffect(() => {
    applySettings();

    const handleStorage = (event: StorageEvent) => {
      if (event.key === settingsKey) {
        applySettings();
      }
    };

    const handleSettingsChanged = () => applySettings();
    const mediaQuery = window.matchMedia(systemThemeQuery);
    const addMediaListener = mediaQuery.addEventListener
      ? () => mediaQuery.addEventListener("change", applySettings)
      : () => mediaQuery.addListener(applySettings);
    const removeMediaListener = mediaQuery.removeEventListener
      ? () => mediaQuery.removeEventListener("change", applySettings)
      : () => mediaQuery.removeListener(applySettings);

    window.addEventListener("storage", handleStorage);
    window.addEventListener("lumimate:settings-changed", handleSettingsChanged);
    addMediaListener();

    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener("lumimate:settings-changed", handleSettingsChanged);
      removeMediaListener();
      // Dashboard dışına client-side geçişte (ör. çıkış) tema auth sayfalarına sızmasın.
      delete document.documentElement.dataset.appearance;
      delete document.documentElement.dataset.density;
    };
  }, []);

  return null;
}

