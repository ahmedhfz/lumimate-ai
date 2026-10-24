"use client";

import { useCallback, useEffect, useRef, type MouseEvent, type RefObject } from "react";
import type { GooEngine } from "./gooey-engine";

// Nav'ı rotayla eşitler (P2 navigate/goo.want mantığı): tıklamada hap hemen yeni sekmeye akar; rota birkaç yüz ms
// sonra değişir. Yolda bir gezinme varken ara rota değerlerine tepki verilmez (yoksa hap eski sekmeye geri akardı).
// Gezinme iptal olursa (aynı rota, hata) birkaç saniye sonra hap gerçek rotaya döner. Süre, yavaş ilk derleme
// (dev) ya da yavaş ağda rota gelmeden hapın geri akmaması için cömert tutuldu.

const IN_FLIGHT_MS = 5000;

export function useGooeySync(engineRef: RefObject<GooEngine | null>, activeIndex: number) {
  const pendingRef = useRef<{ index: number; at: number } | null>(null);
  const activeRef = useRef(activeIndex);
  const resyncRef = useRef(0);

  useEffect(() => {
    activeRef.current = activeIndex;
    const engine = engineRef.current;
    if (!engine) return;
    const pending = pendingRef.current;
    if (pending && pending.index !== activeIndex && Date.now() - pending.at < IN_FLIGHT_MS) return;
    pendingRef.current = null;
    if (engine.target !== activeIndex) engine.activate(activeIndex);
  }, [activeIndex, engineRef]);

  useEffect(() => () => window.clearTimeout(resyncRef.current), []);

  /** Nav bağlantısının onClick'i: değiştirici tuşlu tıklamada (yeni sekme) animasyon yapılmaz. */
  const select = useCallback(
    (index: number, event: MouseEvent<HTMLElement>) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      const engine = engineRef.current;
      if (!engine || engine.target === index) return;
      pendingRef.current = { index, at: Date.now() };
      engine.activate(index);
      window.clearTimeout(resyncRef.current);
      resyncRef.current = window.setTimeout(() => {
        pendingRef.current = null;
        const current = engineRef.current;
        if (current && current.target !== activeRef.current) current.activate(activeRef.current);
      }, IN_FLIGHT_MS + 100);
    },
    [engineRef],
  );

  return select;
}
