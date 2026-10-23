"use client";

import { useEffect, useState } from "react";

/**
 * İlk karede false, bir kare sonra true: halka, çubuk ve bardak boş başlayıp CSS geçişiyle hedef değere dolar.
 * "Hareketi azalt" açıkken geçişleri global kural kısar; değer yine bir kare sonra yerine oturur.
 */
export function useAfterFirstFrame() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setReady(true));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  return ready;
}
