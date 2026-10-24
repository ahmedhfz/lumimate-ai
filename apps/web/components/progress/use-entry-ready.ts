"use client";

import { useEffect, useState } from "react";
import { useLmReducedMotion } from "@/components/ui/glass";

/**
 * Giriş animasyonu bayrağı: ilk karede false (çubuklar 0'dan başlar), iki kare sonra true (CSS geçişiyle dolarlar).
 * Hareketi azalt açıksa baştan true; değerler animasyonsuz yerinde görünür.
 */
export function useEntryReady() {
  const reduce = useLmReducedMotion();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setReady(true));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, []);

  return ready || reduce;
}
