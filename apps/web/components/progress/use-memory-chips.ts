"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// "Senden öğrenilenler": Lumi'nin kayıtlı bilgileri (GET /api/ai/memories, önem ve güncellik sırasıyla).
// Yalnız okuma; yönetim (ekle/sil) Ayarlar → AI sekmesindedir.

type MemoryRow = { id: string; content: string };

export type MemoryChipsState =
  | { status: "loading" }
  /** retrying: hata satırı yeniden denenirken yerinde kalır (iskelete dönmez, odaktaki düğme kaybolmaz). */
  | { status: "error"; retrying: boolean; retried: boolean }
  | { status: "ready"; items: MemoryRow[] };

function isMemoryRow(value: unknown): value is MemoryRow {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as MemoryRow).id === "string" &&
    typeof (value as MemoryRow).content === "string"
  );
}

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
      const response = await fetch("/api/ai/memories", { signal: controller.signal, cache: "no-store" });
      const data = (await response.json().catch(() => null)) as { memories?: unknown } | null;
      if (controller.signal.aborted) return;
      if (!response.ok || !Array.isArray(data?.memories)) {
        fail();
        return;
      }
      failedRef.current = false;
      setState({
        status: "ready",
        items: data.memories.filter(isMemoryRow).filter((memory) => memory.content.trim().length > 0),
      });
    } catch {
      if (!controller.signal.aborted) fail();
    }
  }, []);

  useEffect(() => {
    void load();
    return () => controllerRef.current?.abort();
  }, [load]);

  return { state, reload: load };
}
