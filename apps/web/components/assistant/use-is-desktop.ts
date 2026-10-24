"use client";

import { useSyncExternalStore } from "react";

// Kabuğun kırılımı (lg = 1024): altında mobil kabuk (alt nav), üstünde web kenar çubuğu.
// Yalnız DOM yerleşimi CSS ile çözülemeyen yerde kullanılır (mobil yazma alanı body'ye portal edilir).
// Sunucuda ve hidrasyon karesinde true: masaüstü düzeni SSR'da tamdır, mobilde hidrasyondan hemen sonra düzelir.

const desktopQuery = "(min-width: 1024px)";

function subscribe(onChange: () => void) {
  const media = window.matchMedia(desktopQuery);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

const getSnapshot = () => window.matchMedia(desktopQuery).matches;
const getServerSnapshot = () => true;

export function useIsDesktop(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
