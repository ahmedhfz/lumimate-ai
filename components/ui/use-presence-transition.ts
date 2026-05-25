"use client";

import { useEffect, useState } from "react";

export const presenceExitMs = 220;

// Kapanışta component'i kısa süre DOM'da tutuyoruz; animasyon kesilmeden biter.
export function usePresenceTransition(open: boolean, exitMs = presenceExitMs) {
  const [render, setRender] = useState(open);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    if (open) {
      setRender(true);
      setClosing(false);
      return;
    }

    if (!render) {
      return;
    }

    setClosing(true);
    const timeout = window.setTimeout(() => {
      setRender(false);
      setClosing(false);
    }, exitMs);

    return () => window.clearTimeout(timeout);
  }, [exitMs, open, render]);

  return { render, closing };
}
