"use client";

import { useSyncExternalStore } from "react";

// "Hareketi azalt": uygulama ayarı (html[data-reduce-motion], SettingsApplier) ya da sistem tercihi.
// CSS animasyonları globals.css'te kısılır; bu kanca JS tarafı (sayaçlar, rAF, zamanlayıcılar) içindir.

const reducedMotionQuery = "(prefers-reduced-motion: reduce)";

function getSnapshot() {
  return (
    document.documentElement.hasAttribute("data-reduce-motion") || window.matchMedia(reducedMotionQuery).matches
  );
}

function getServerSnapshot() {
  return false;
}

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-reduce-motion"] });
  const media = window.matchMedia(reducedMotionQuery);
  media.addEventListener?.("change", onChange);
  return () => {
    observer.disconnect();
    media.removeEventListener?.("change", onChange);
  };
}

export function useLmReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
