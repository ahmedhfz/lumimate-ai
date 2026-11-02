"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { addDaysToDateKey, type MutationResult } from "@lumimate/shared";
import { taskFailureToastText } from "@/lib/features/tasks/feedback";
import type { AppTask, TaskFormValues } from "@/lib/features/tasks/types";
import { getTodayDateKey } from "@/lib/task-data";
import { useLmReducedMotion } from "@/components/ui/glass";
import { useOptionalToast } from "@/components/tasks/task-toast";
import { dativeDayLabel, taskToFormValues } from "@/components/tasks/task-visuals";
import { isOpenTask, istanbulNowMinutes, pickFocusTask, type FocusPhase } from "./today-model";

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
 * Odak görevi saate bağlıdır (pickFocusTask): şu an süren, yoksa en yakın gelecek görev.
 */
export function useFocusCompletion(
  tasks: AppTask[],
  nowMinutes: number | null,
  toggle: (task: AppTask) => unknown,
) {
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
  const focus = locked ?? pickFocusTask(tasks, nowMinutes);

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
 * Görevi tamamla / yeniden aç + genel toast (TaskDetailSheet ile aynı metinler ve davranış): "Görev tamamlandı · +20 XP
 * · Geri al" ya da "Görev yeniden açıldı". Değişiklik iyimser; sunucu hatasında görev eski durumuna döner ve kutlamanın
 * yerini "Görev tamamlanamadı · Tekrar dene" alır (geri almanın hatası da "Tekrar dene"li). Sessiz geri dönüş yok.
 */
export function useToggleTaskWithToast(toggleTask: (task: AppTask) => Promise<MutationResult<void>>) {
  const toast = useOptionalToast();

  return useCallback(
    (task: AppTask) => {
      const run = (target: AppTask): Promise<MutationResult<void>> => {
        const completing = target.status !== "done";
        const reopen = { ...target, status: "done" as const };
        const undoCompletion = () =>
          void toggleTask(reopen).then((result) => {
            if (!result.ok) {
              toast?.showToast({ text: taskFailureToastText("reopen"), kind: "error", onRetry: undoCompletion });
            }
          });
        toast?.showToast(
          completing
            ? { text: `Görev tamamlandı · +${target.xpReward} XP`, kind: "done", onUndo: undoCompletion }
            : { text: "Görev yeniden açıldı", kind: "info" },
        );
        return toggleTask(target).then((result) => {
          if (!result.ok) {
            toast?.showToast({
              text: taskFailureToastText(completing ? "complete" : "reopen"),
              kind: "error",
              onRetry: () => void run(target),
            });
          }
          return result;
        });
      };
      return run(task);
    },
    [toast, toggleTask],
  );
}

/**
 * "Görev silindi · Geri al" toast'ının geri alma eylemi (TaskUndoToast onUndo): geri yükleme başarısızsa
 * "Görev geri yüklenemedi · Tekrar dene". Tekrar dene aynı silmeyi geri yükler: veri katmanının `undoDeleteTask`'ı silinen
 * görevi oluşturulduğu render'ın kapanışında tutar (toast duyurulurken bağlanan çağrı), hata sonrası durum boşalsa da.
 */
export function useUndoDeleteWithToast(undoDeleteTask: () => Promise<MutationResult<void>>) {
  const toast = useOptionalToast();

  return useCallback(async () => {
    const undo = undoDeleteTask;
    const attempt = async () => {
      const result = await undo();
      if (!result.ok) {
        toast?.showToast({ text: taskFailureToastText("restore"), kind: "error", onRetry: () => void attempt() });
      }
    };
    await attempt();
  }, [toast, undoDeleteTask]);
}

type SaveTask = (values: TaskFormValues, taskId?: string, options?: { intent?: "postpone" }) => Promise<MutationResult<void>>;

/**
 * Görevleri bir gün sonraya taşır (görev detayındaki ertelemeyle aynı yol: saveTask, tarih +1 gün) ve "Geri al"lı
 * toast gösterir; geri al eski tarihleri yazar. Tek görevde "Görev yarına ertelendi", birden çokta "N görev yarına
 * taşındı". Kaydetme iyimserdir: sunucu hatasını veri katmanı "Tekrar dene"li bildirimle duyurur; burada yalnız yerel
 * doğrulama hatası (ok: false) sayılır, kısmi hatada yalnız taşınanlar geri alınır. Sonuç: taşınan görev sayısı.
 */
export function usePostponeTasks(saveTask: SaveTask) {
  const toast = useOptionalToast();

  return useCallback(
    (targets: AppTask[]): Promise<number> => {
      const attempt = async (open: AppTask[]): Promise<number> => {
        if (open.length === 0) return 0;
        const todayKey = getTodayDateKey();
        // Yazmalar veri katmanının sırasından geçer; liste yalnız sonuncudan sonra yeniden okunur.
        const results = await Promise.all(
          open.map((task) =>
            saveTask({ ...taskToFormValues(task), dueDate: addDaysToDateKey(task.dueDate, 1) }, task.id, {
              intent: "postpone",
            }),
          ),
        );
        const moved = open.filter((_, index) => results[index].ok);
        if (moved.length === 0) {
          toast?.showToast({
            text: taskFailureToastText("postpone", undefined, open.length),
            kind: "error",
            onRetry: () => void attempt(open),
          });
          return 0;
        }
        // Geri al eski değerleri yazar (görev detayındaki ertelemenin geri alması gibi); sunucu hatasını veri katmanı duyurur.
        const undo = () =>
          void Promise.all(moved.map((task) => saveTask(taskToFormValues(task), task.id))).then((undone) => {
            const failed = undone.filter((result) => !result.ok).length;
            if (failed) toast?.showToast({ text: taskFailureToastText("update", undefined, failed), kind: "error" });
          });
        const day = dativeDayLabel(addDaysToDateKey(moved[0].dueDate, 1), todayKey);
        const text =
          moved.length < open.length
            ? `${moved.length} görev ${day} taşındı, ${open.length - moved.length} görev taşınamadı`
            : open.length === 1
              ? `Görev ${day} ertelendi`
              : `${moved.length} görev ${day} taşındı`;
        toast?.showToast({ text, kind: "calendar", onUndo: undo });
        return moved.length;
      };
      return attempt(targets.filter(isOpenTask));
    },
    [saveTask, toast],
  );
}
