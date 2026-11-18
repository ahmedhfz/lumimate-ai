"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { parseMemoryVersions, parseMemoryView, type MemoryVersionView, type MemoryView } from "@/lib/ai/memory/view";
import { MEMORY_CHANGED_EVENT } from "@/lib/events";
import type { ActionResult, LoadStatus } from "./use-settings-data";

// Ayarlar › AI › Lumi'nin belleği: tek bellek belgesinin verisi (GET/POST/PUT/PATCH /api/ai/memory, GET/POST
// /api/ai/memory/versions). Yalnız AI sekmesi ilk açıldığında yüklenir. Yazmalar iyimser değildir: belge yalnız sunucu
// onaylayınca güncellenir; sürüm çakışmasında (başka sekme, sohbetteki yazma) güncel belge yeniden okunur ve hata metni
// döner. Her başarılı yazmadan sonra `MEMORY_CHANGED_EVENT` yayınlanır (Asistan paneli, İlerleme yenilenir); başka bir
// yerde değişince (sohbette "Geri al") burası da yeniden okur.

const networkError = "Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene.";

type MemoryResponse = { memory?: unknown; error?: string; code?: string };

async function readJson<T>(response: Response): Promise<T> {
  return (await response.json().catch(() => ({}))) as T;
}

function announceChange() {
  window.dispatchEvent(new Event(MEMORY_CHANGED_EVENT));
}

export function useMemoryDocument(enabled: boolean) {
  const [status, setStatus] = useState<LoadStatus>("loading");
  const [memory, setMemory] = useState<MemoryView | null>(null);
  const [loadError, setLoadError] = useState("");
  const [migrating, setMigrating] = useState(false);
  const requestRef = useRef(0);
  const memoryRef = useRef<MemoryView | null>(null);
  // Bu kancanın kendi yazmasından sonraki olay yeniden okuma yapmasın.
  const selfChangeRef = useRef(false);

  const apply = useCallback((next: MemoryView) => {
    memoryRef.current = next;
    setMemory(next);
    setStatus("ready");
  }, []);

  const load = useCallback(async () => {
    const requestId = ++requestRef.current;
    if (!memoryRef.current) setStatus("loading");
    setLoadError("");
    try {
      const response = await fetch("/api/ai/memory", { cache: "no-store" });
      const data = await readJson<MemoryResponse>(response);
      if (requestId !== requestRef.current) return;
      const view = response.ok ? parseMemoryView(data.memory) : null;
      if (!view) throw new Error(data.error || "Bellek yüklenemedi.");
      apply(view);
    } catch (error) {
      if (requestId !== requestRef.current) return;
      setLoadError(error instanceof TypeError ? networkError : error instanceof Error ? error.message : "Bellek yüklenemedi.");
      setStatus("error");
    }
  }, [apply]);

  const [started, setStarted] = useState(false);
  useEffect(() => {
    if (!enabled || started) return;
    setStarted(true);
    void load();
  }, [enabled, started, load]);

  useEffect(() => {
    if (!started) return;
    const handleChange = () => {
      if (selfChangeRef.current) {
        selfChangeRef.current = false;
        return;
      }
      void load();
    };
    window.addEventListener(MEMORY_CHANGED_EVENT, handleChange);
    return () => window.removeEventListener(MEMORY_CHANGED_EVENT, handleChange);
  }, [started, load]);

  /** Ortak yazma: sunucu belgeyi dönerse uygulanır ve olay yayınlanır; 409 çakışmada güncel belge okunur. */
  const write = useCallback(
    async (url: string, init: RequestInit, fallbackError: string): Promise<ActionResult<MemoryView>> => {
      try {
        const response = await fetch(url, { ...init, headers: { "Content-Type": "application/json" } });
        const data = await readJson<MemoryResponse>(response);
        const view = response.ok ? parseMemoryView(data.memory) : null;
        if (!view) {
          if (data.code === "conflict") void load();
          return { ok: false, error: data.error || fallbackError };
        }
        requestRef.current += 1;
        apply(view);
        selfChangeRef.current = true;
        announceChange();
        return { ok: true, data: view };
      } catch {
        return { ok: false, error: networkError };
      }
    },
    [apply, load],
  );

  /** Eski kayıtları tek belgeye taşır (panel ilk açıldığında, gerekiyorsa bir kez). */
  const migrate = useCallback(async () => {
    setMigrating(true);
    const result = await write("/api/ai/memory", { method: "POST", body: JSON.stringify({ action: "migrate" }) }, "Bellek taşınamadı.");
    setMigrating(false);
    return result;
  }, [write]);

  const save = useCallback(
    (content: string) =>
      write(
        "/api/ai/memory",
        { method: "PUT", body: JSON.stringify({ content, expectedVersion: memoryRef.current?.version ?? 0 }) },
        "Bellek kaydedilemedi.",
      ),
    [write],
  );

  const setMemoryEnabled = useCallback(
    (next: boolean) => write("/api/ai/memory", { method: "PATCH", body: JSON.stringify({ enabled: next }) }, "Ayar kaydedilemedi."),
    [write],
  );

  const restore = useCallback(
    (version: number) =>
      write(
        "/api/ai/memory/versions",
        { method: "POST", body: JSON.stringify({ version, expectedVersion: memoryRef.current?.version ?? 0 }) },
        "Sürüm geri yüklenemedi.",
      ),
    [write],
  );

  const loadVersions = useCallback(async (): Promise<ActionResult<MemoryVersionView[]>> => {
    try {
      const response = await fetch("/api/ai/memory/versions", { cache: "no-store" });
      const data = await readJson<{ versions?: unknown; error?: string }>(response);
      if (!response.ok) return { ok: false, error: data.error || "Geçmiş yüklenemedi." };
      return { ok: true, data: parseMemoryVersions(data.versions) };
    } catch {
      return { ok: false, error: networkError };
    }
  }, []);

  return { status, memory, loadError, migrating, reload: load, migrate, save, setEnabled: setMemoryEnabled, restore, loadVersions };
}

export type MemoryDocumentApi = ReturnType<typeof useMemoryDocument>;
