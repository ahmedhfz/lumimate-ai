"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/**
 * Sayfa hidrasyonu bitti mi? Sunucu HTML'inde ve hidrasyon karesinde false, sonra true.
 * Auth formlarının gönder butonu bu süre boyunca pasif tutulur: JS yüklenmeden Enter'a basılırsa tarayıcı formu
 * GET ile gönderip e-posta ve şifreyi adres çubuğuna yazardı (varsayılan buton pasifken örtük gönderim olmaz).
 */
export function useHydrated() {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
