"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { parseMemoryView } from "@/lib/ai/memory/view";
import { MEMORY_CHANGED_EVENT } from "@/lib/events";

// "Senden öğrenilenler": Lumi'nin bellek belgesindeki notlar (GET /api/ai/memory; belgenin bölüm sırasıyla).
// Yalnız okuma; yönetim (düzenleme, geçmiş, aç/kapa) Ayarlar → AI sekmesindedir. Bellek kapalıysa not gösterilmez.

type MemoryRow = { id: string; content: string };

export type MemoryChipsState =
  | { status: "loading" }
  /** retrying: hata satırı yeniden denenirken yerinde kalır (iskelete dönmez, odaktaki düğme kaybolmaz). */
  | { status: "error"; retrying: boolean; retried: boolean }
  | { status: "ready"; items: MemoryRow[] };

export function useMemoryChips() {
  const [state, setState] = useState<MemoryChipsState>({ status: "loading" });
  const controllerRef = useRef<AbortController | null>(null);
  // Son yükleme hatayla bitti: sıradaki yükleme bir yeniden denemedir.
  const failedRef = useRef(false);

  const load = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const retry = failedRef.current;
    setState(retry ? { status: "error", retrying: true, retried: false } : { status: "loading" });
    const fail = () => {
      failedRef.current = true;
      setState({ status: "error", retrying: false, retried: retry });
    };

    try {
      const response = await fetch("/api/ai/memory", { signal: controller.signal, cache: "no-store" });
      const data = (await response.json().catch(() => null)) as { memory?: unknown } | null;
      if (controller.signal.aborted) return;
      const memory = response.ok ? parseMemoryView(data?.memory) : null;
      if (!memory) {
        fail();
        return;
      }
      failedRef.current = false;
      setState({
        status: "ready",
        items: memory.enabled
          ? memory.sections.flatMap((section) =>
              section.lines.map((content, index) => ({ id: `${section.section}-${index}`, content })),
            )
          : [],
      });
    } catch {
      if (!controller.signal.aborted) fail();
    }
  }, []);

  useEffect(() => {
    void load();
    const reload = () => void load();
    window.addEventListener(MEMORY_CHANGED_EVENT, reload);
    return () => {
      window.removeEventListener(MEMORY_CHANGED_EVENT, reload);
      controllerRef.current?.abort();
    };
  }, [load]);

  return { state, reload: load };
}
