"use client";

import { useCallback, useEffect, useState } from "react";

/** Saniye sayacı (kodu yeniden gönderme beklemesi). `start(n)` yeniden başlatır. */
export function useCooldown(initialSeconds = 0) {
  const [seconds, setSeconds] = useState(initialSeconds);

  useEffect(() => {
    if (seconds <= 0) return;
    const timeout = window.setTimeout(() => setSeconds((current) => Math.max(0, current - 1)), 1000);
    return () => window.clearTimeout(timeout);
  }, [seconds]);

  const start = useCallback((value: number) => setSeconds(value), []);

  return [seconds, start] as const;
}
