"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AiTone } from "@lumimate/shared";
import { useIntroSaved } from "@/components/onboarding/OnboardingContext";
import { PROFILE_CHANGED_EVENT } from "@/lib/events";
import { defaultUserPreferences } from "@/lib/onboarding/preferences";
import type { MemoryItem } from "./types";

// Asistan ekranının yan verileri (yalnız okuma): AI tonu (GET /api/user-preferences) ve kayıtlı bilgiler
// (GET /api/ai/memories). Tercih kaydı yoksa sunucudaki varsayılan ton geçerlidir (Ayarlar da onu gösterir).

type ToneState = { status: "loading" } | { status: "ready"; tone: AiTone } | { status: "error" };
type MemoryState = { status: "loading" } | { status: "ready"; items: MemoryItem[] } | { status: "error" };

type PreferencesResponse = { preferences?: { aiTone?: AiTone } | null };
type MemoriesResponse = { memories?: { id?: unknown; type?: unknown; content?: unknown }[] };

async function fetchTone(signal: AbortSignal): Promise<ToneState> {
  const response = await fetch("/api/user-preferences", { signal });
  if (!response.ok) return { status: "error" };
  const data = (await response.json().catch(() => ({}))) as PreferencesResponse;
  return { status: "ready", tone: data.preferences?.aiTone ?? defaultUserPreferences.aiTone };
}

async function fetchMemories(signal: AbortSignal): Promise<MemoryState> {
  const response = await fetch("/api/ai/memories", { signal });
  if (!response.ok) return { status: "error" };
  const data = (await response.json().catch(() => ({}))) as MemoriesResponse;
  const items = (data.memories ?? []).flatMap((memory) =>
    typeof memory.id === "string" && typeof memory.content === "string" && memory.content.trim()
      ? [{ id: memory.id, type: typeof memory.type === "string" ? memory.type : "", content: memory.content.trim() }]
      : [],
  );
  return { status: "ready", items };
}

function isAbort(error: unknown) {
  return error instanceof DOMException && error.name === "AbortError";
}

export function useAssistantContext() {
  const [tone, setTone] = useState<ToneState>({ status: "loading" });
  const [memories, setMemories] = useState<MemoryState>({ status: "loading" });
  const toneAbortRef = useRef<AbortController | null>(null);
  const memoryAbortRef = useRef<AbortController | null>(null);

  const refreshTone = useCallback(() => {
    toneAbortRef.current?.abort();
    const controller = new AbortController();
    toneAbortRef.current = controller;
    fetchTone(controller.signal)
      .then((state) => {
        if (!controller.signal.aborted) setTone(state);
      })
      .catch((error: unknown) => {
        if (!isAbort(error)) setTone({ status: "error" });
      });
  }, []);

  const refreshMemories = useCallback(() => {
    memoryAbortRef.current?.abort();
    const controller = new AbortController();
    memoryAbortRef.current = controller;
    fetchMemories(controller.signal)
      .then((state) => {
        if (!controller.signal.aborted) setMemories(state);
      })
      .catch((error: unknown) => {
        if (!isAbort(error)) setMemories({ status: "error" });
      });
  }, []);

  useEffect(() => {
    refreshTone();
    refreshMemories();
    const handleProfileChanged = () => {
      refreshTone();
      refreshMemories();
    };
    window.addEventListener(PROFILE_CHANGED_EVENT, handleProfileChanged);
    return () => {
      window.removeEventListener(PROFILE_CHANGED_EVENT, handleProfileChanged);
      toneAbortRef.current?.abort();
      memoryAbortRef.current?.abort();
    };
  }, [refreshMemories, refreshTone]);

  // Asistan tanıtımı (tam ekran katman) AI tonunu kaydedince ton yeniden okunur (karşılama ve "Ton:" satırı).
  useIntroSaved((flow) => {
    if (flow === "assistant") refreshTone();
  });

  return { tone, memories, refreshMemories };
}
