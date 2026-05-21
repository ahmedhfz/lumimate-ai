"use client";

import { useEffect } from "react";

type StoredSettings = {
  appearanceMode?: "Lila Soft" | "Sade" | "Sistem";
  density?: "Rahat" | "Dengeli" | "Kompakt";
  reduceMotion?: boolean;
};

const settingsKey = "lumimate:settings";

function applySettings() {
  let settings: StoredSettings = {};

  try {
    const stored = window.localStorage.getItem(settingsKey);
    settings = stored ? (JSON.parse(stored) as StoredSettings) : {};
  } catch {
    settings = {};
  }

  document.documentElement.dataset.appearance = settings.appearanceMode ?? "Lila Soft";
  document.documentElement.dataset.density = settings.density ?? "Dengeli";
  document.documentElement.dataset.reduceMotion = settings.reduceMotion ? "true" : "false";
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

    window.addEventListener("storage", handleStorage);
    window.addEventListener("lumimate:settings-changed", handleSettingsChanged);

    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener("lumimate:settings-changed", handleSettingsChanged);
    };
  }, []);

  return null;
}

