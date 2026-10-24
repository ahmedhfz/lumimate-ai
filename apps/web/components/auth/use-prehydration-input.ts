"use client";

import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * Hidrasyondan önce yazılan değeri kontrollü state'e alır.
 *
 * Sunucu HTML'indeki alan JS yüklenmeden de yazılabilir (yavaş ağ, hızlı kullanıcı). React hidrasyonda DOM değerine
 * dokunmaz ama state ilk değerinde kalır: gönderimde "E-posta gerekli" çıkar, ilk yeniden çizimde de alan boşalır.
 * İlk commit'te input'un değeri state'ten farklıysa state'e yazılır. useLayoutEffect: boyamadan ve gönder butonu
 * etkinleşmeden (bkz. useHydrated) önce çalışır. İstemcide sonradan açılan alanda değerler aynıdır, iş yapmaz.
 * Hidrasyondan sonraki her değişiklik zaten onChange ile gelir.
 */
export function usePrehydrationInput(
  ref: RefObject<HTMLInputElement | null>,
  value: string,
  onChange: (value: string) => void,
) {
  // Yalnız ilk render'daki değer ve setter gerekir.
  const initial = useRef({ value, onChange });

  useLayoutEffect(() => {
    const input = ref.current;
    if (input && input.value !== initial.current.value) initial.current.onChange(input.value);
  }, [ref]);
}
