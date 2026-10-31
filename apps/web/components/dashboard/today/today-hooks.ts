"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { MutationResult } from "@lumimate/shared";
import type { AppTask } from "@/lib/features/tasks/types";
import { useLmReducedMotion } from "@/components/ui/glass";
import { useOptionalToast } from "@/components/tasks/task-toast";
import { isOpenTask, istanbulNowMinutes, type FocusPhase } from "./today-model";

// Bugün / Gün Akışı ekranlarının ortak istemci kancaları.

function subscribeClock(onChange: () => void) {
  const timer = window.setInterval(onChange, 30_000);
  document.addEventListener("visibilitychange", onChange);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", onChange);
  };
}

const getNowServerSnapshot = () => null;

/**
 * Europe/Istanbul'da şu an (dakika). Sunucuda ve hidrasyon karesinde null: "48 dk sonra" gibi metinler
 * hidrasyon uyuşmazlığı üretmez; sayfa açık kaldıkça yarım dakikada bir güncellenir.
 */
export function useIstanbulNowMinutes(): number | null {
  return useSyncExternalStore(subscribeClock, istanbulNowMinutes, getNowServerSnapshot);
}

/**
 * Giriş animasyonu için "seviye hazır" bayrağı (P2 levelReady): küre, yüzde ve çubuklar 0'dan dolar.
 * Hareketi azalt açıkken hemen true.
 */
export function useLevelReady(delayMs = 350): boolean {
  const reduceMotion = useLmReducedMotion();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (ready) return;
    const timer = window.setTimeout(() => setReady(true), reduceMotion ? 0 : delayMs);
    return () => window.clearTimeout(timer);
  }, [delayMs, ready, reduceMotion]);

  return ready || reduceMotion;
}

/**
 * "Sıradaki" kartının tamamlama akışı (P2 complete): görev tamamlanır (iyimser + toast), kart ~1,25 sn
 * "Tamamlandı · +XP" gösterir (görev kilitli), sonra içerik sola çıkar ve sıradaki görev sağdan gelir.
 */
export function useFocusCompletion(tasks: AppTask[], toggle: (task: AppTask) => unknown) {
  const [lockId, setLockId] = useState<string | null>(null);
  const [phase, setPhase] = useState<FocusPhase>("idle");
  const [burst, setBurst] = useState(false);
  const timers = useRef<number[]>([]);

  useEffect(
    () => () => {
      timers.current.forEach((timer) => window.clearTimeout(timer));
      timers.current = [];
    },
    [],
  );

  const locked = lockId ? (tasks.find((task) => task.id === lockId) ?? null) : null;
  const focus = locked ?? tasks.find(isOpenTask) ?? null;

  const complete = useCallback(
    (task: AppTask) => {
      if (phase !== "idle" || !isOpenTask(task)) return;
      timers.current.forEach((timer) => window.clearTimeout(timer));
      timers.current = [];
      const later = (ms: number, run: () => void) => timers.current.push(window.setTimeout(run, ms));
      setLockId(task.id);
      setPhase("success");
      setBurst(false);
      toggle(task);
      later(40, () => setBurst(true));
      later(1250, () => setPhase("out"));
      later(1560, () => {
        setLockId(null);
        setPhase("in");
      });
      later(1620, () => setPhase("idle"));
    },
    [phase, toggle],
  );

  return { focus, phase, burst, complete };
}

/**
 * Görevi tamamla / yeniden aç + genel toast (TaskDetailSheet ile aynı metinler):
 * "Görev tamamlandı · +20 XP · Geri al" ya da "Görev yeniden açıldı". Değişiklik iyimser; hata toast'la bildirilir.
 */
export function useToggleTaskWithToast(toggleTask: (task: AppTask) => Promise<MutationResult<void>>) {
  const toast = useOptionalToast();

  return useCallback(
    (task: AppTask) => {
      const completing = task.status !== "done";
      toast?.showToast(
        completing
          ? {
              text: `Görev tamamlandı · +${task.xpReward} XP`,
              kind: "done",
              // Geri al: görevi yeniden açar; başarısızsa sessiz kalmaz (iyimser değişiklik geri döner, kullanıcı bilir).
              // Metin sabit (TaskDetailSheet ile aynı): hata bir geri alma hatası olarak anlatılır.
              onUndo: () =>
                void toggleTask({ ...task, status: "done" }).then((result) => {
                  if (!result.ok) toast?.showToast({ text: "Görev geri alınamadı.", kind: "info" });
                }),
            }
          : { text: "Görev yeniden açıldı", kind: "info" },
      );
      return toggleTask(task).then((result) => {
        if (!result.ok) toast?.showToast({ text: result.error || "Görev güncellenemedi.", kind: "info" });
        return result;
      });
    },
    [toast, toggleTask],
  );
}

/**
 * "Görev silindi · Geri al" toast'ının geri alma eylemi (TaskUndoToast onUndo): geri yükleme başarısızsa
 * hata toast'la bildirilir. Görev listesi hazırken veri katmanının hata metni sayfada gösterilmediği için gerekli.
 */
export function useUndoDeleteWithToast(undoDeleteTask: () => Promise<MutationResult<void>>) {
  const toast = useOptionalToast();

  return useCallback(async () => {
    const result = await undoDeleteTask();
    if (!result.ok) toast?.showToast({ text: "Görev geri alınamadı.", kind: "info" });
  }, [toast, undoDeleteTask]);
}
