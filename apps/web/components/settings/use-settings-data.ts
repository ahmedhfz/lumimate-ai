"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { UserMemoryType } from "@/lib/ai/memory-builder";
import type { UserMemoryManagementRow } from "@/lib/ai/memory-service";
import { PROFILE_CHANGED_EVENT } from "@/lib/events";
import { defaultUserPreferences, type UserPreferencePayload } from "@/lib/onboarding/preferences";

// Ayarlar AI sekmesinin verisi: mevcut API rotaları (GET/POST/PATCH/DELETE /api/ai/memories, GET/PATCH /api/user-preferences).
// Yalnız AI sekmesi ilk açıldığında yüklenir (enabled); sonra sekme değişse de veri tutulur.

export type MemoryRow = UserMemoryManagementRow;
export type LoadStatus = "loading" | "ready" | "error";
export type ActionResult<T = void> = { ok: true; data: T } | { ok: false; error: string };

async function readJson<T>(response: Response): Promise<T> {
  return (await response.json().catch(() => ({}))) as T;
}

const networkError = "Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene.";

export function useMemories(enabled: boolean) {
  const [status, setStatus] = useState<LoadStatus>("loading");
  const [memories, setMemories] = useState<MemoryRow[]>([]);
  const [loadError, setLoadError] = useState("");
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++requestRef.current;
    setStatus("loading");
    setLoadError("");
    try {
      const response = await fetch("/api/ai/memories", { cache: "no-store" });
      const data = await readJson<{ memories?: MemoryRow[]; error?: string }>(response);
      if (requestId !== requestRef.current) return;
      if (!response.ok) throw new Error(data.error || "Kayıtlı bilgiler yüklenemedi.");
      setMemories(data.memories ?? []);
      setStatus("ready");
    } catch (error) {
      if (requestId !== requestRef.current) return;
      setLoadError(error instanceof TypeError ? networkError : error instanceof Error ? error.message : "Kayıtlı bilgiler yüklenemedi.");
      setStatus("error");
    }
  }, []);

  const [started, setStarted] = useState(false);
  useEffect(() => {
    if (!enabled || started) return;
    setStarted(true);
    void load();
  }, [enabled, started, load]);

  /** Sunucuda yumuşak siler; listeden çıkarır. */
  const remove = useCallback(async (memory: MemoryRow): Promise<ActionResult> => {
    try {
      const response = await fetch(`/api/ai/memories?id=${encodeURIComponent(memory.id)}`, { method: "DELETE" });
      const data = await readJson<{ error?: string }>(response);
      if (!response.ok) return { ok: false, error: data.error || "Bilgi silinemedi." };
    } catch {
      return { ok: false, error: networkError };
    }
    setMemories((current) => current.filter((item) => item.id !== memory.id));
    return { ok: true, data: undefined };
  }, []);

  /**
   * Bilgi ekler (ya da aynı tür + içerik zaten varsa sunucu onu tazeler). insertAt verilirse listede o sıraya
   * konur (silmeyi geri alma: aynı içerik ve türle yeniden kaydedilir; önem türden türetildiği için aynı kalır).
   * Yükleme durumuna dokunmaz: liste yüklenmeden "hazır" sayılmaz (panel eklemeyi yalnız liste hazırken gösterir;
   * sürmekte olan bir GET'in cevabı yerel eklemeyi ezerdi).
   */
  const add = useCallback(async (content: string, type: UserMemoryType, insertAt?: number): Promise<ActionResult<MemoryRow>> => {
    let memory: MemoryRow;
    try {
      const response = await fetch("/api/ai/memories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content, type }),
      });
      const data = await readJson<{ memory?: MemoryRow; error?: string }>(response);
      if (!response.ok || !data.memory) return { ok: false, error: data.error || "Bilgi kaydedilemedi." };
      memory = data.memory;
    } catch {
      return { ok: false, error: networkError };
    }
    setMemories((current) => {
      const rest = current.filter((item) => item.id !== memory.id);
      const at = insertAt === undefined ? 0 : Math.min(Math.max(insertAt, 0), rest.length);
      return [...rest.slice(0, at), memory, ...rest.slice(at)];
    });
    return { ok: true, data: memory };
  }, []);

  /**
   * Kaydın içeriğini ve/veya türünü düzenler (PATCH). İyimser değildir: liste yalnız sunucu onaylayınca dönen kayıtla
   * güncellenir; hata metni (400 geçersiz/hassas, 404 silinmiş, 409 aynısı var) çağırana döner.
   */
  const update = useCallback(
    async (id: string, patch: { content?: string; type?: UserMemoryType }): Promise<ActionResult<MemoryRow>> => {
      let memory: MemoryRow;
      try {
        const response = await fetch("/api/ai/memories", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id, ...patch }),
        });
        const data = await readJson<{ memory?: MemoryRow; error?: string }>(response);
        if (!response.ok || !data.memory) return { ok: false, error: data.error || "Bilgi güncellenemedi." };
        memory = data.memory;
      } catch {
        return { ok: false, error: networkError };
      }
      setMemories((current) => current.map((item) => (item.id === memory.id ? memory : item)));
      return { ok: true, data: memory };
    },
    [],
  );

  return { status, memories, loadError, reload: load, remove, add, update };
}

export function usePreferences(enabled: boolean) {
  const [status, setStatus] = useState<LoadStatus>("loading");
  const [preferences, setPreferences] = useState<UserPreferencePayload>(defaultUserPreferences);
  const [loadError, setLoadError] = useState("");
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++requestRef.current;
    setStatus("loading");
    setLoadError("");
    try {
      const response = await fetch("/api/user-preferences", { cache: "no-store" });
      const data = await readJson<{ preferences?: UserPreferencePayload | null; error?: string }>(response);
      if (requestId !== requestRef.current) return;
      if (!response.ok) throw new Error(data.error || "AI tercihleri yüklenemedi.");
      // Kayıt yoksa (tanıtım cevaplanmamış) varsayılanlar gösterilir; ilk kayıt bütün alanları yazar.
      setPreferences(data.preferences ?? defaultUserPreferences);
      setStatus("ready");
    } catch (error) {
      if (requestId !== requestRef.current) return;
      setLoadError(error instanceof TypeError ? networkError : error instanceof Error ? error.message : "AI tercihleri yüklenemedi.");
      setStatus("error");
    }
  }, []);

  const [started, setStarted] = useState(false);
  useEffect(() => {
    if (!enabled || started) return;
    setStarted(true);
    void load();
  }, [enabled, started, load]);

  /** PATCH bütün anahtarları ister (route hasExactKeys); başarıda kabuk/sohbet yenilensin diye olay yayınlanır. */
  const save = useCallback(async (next: UserPreferencePayload): Promise<ActionResult> => {
    try {
      const response = await fetch("/api/user-preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preferences: next }),
      });
      const data = await readJson<{ preferences?: UserPreferencePayload; error?: string }>(response);
      if (!response.ok || !data.preferences) return { ok: false, error: data.error || "AI tercihleri kaydedilemedi." };
      setPreferences(data.preferences);
    } catch {
      return { ok: false, error: networkError };
    }
    window.dispatchEvent(new Event(PROFILE_CHANGED_EVENT));
    return { ok: true, data: undefined };
  }, []);

  return { status, preferences, loadError, reload: load, save };
}
