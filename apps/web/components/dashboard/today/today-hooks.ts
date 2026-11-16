"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { addDaysToDateKey, type MutationResult } from "@lumimate/shared";
import { taskFailureToastText } from "@/lib/features/tasks/feedback";
import type { AppTask, TaskFormValues } from "@/lib/features/tasks/types";
import { getTodayDateKey } from "@/lib/task-data";
import type { TaskDrop } from "@/lib/use-dashboard-data";
import { useLmReducedMotion } from "@/components/ui/glass";
import { useOptionalToast } from "@/components/tasks/task-toast";
import { taskToFormValues } from "@/components/tasks/task-visuals";
import { moveToastText } from "./carryover-model";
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

type SaveTask = (
  values: TaskFormValues,
  taskId?: string,
  options?: { intent?: "postpone" | "move" },
) => Promise<MutationResult<void>>;

/** Taşınan görevin yeni form değerleri (tarih, gerekirse saat). */
type MovePlan = (task: AppTask) => TaskFormValues;

/**
 * Görevleri taşır (görev detayındaki ertelemeyle aynı yol: saveTask) ve "Geri al"lı toast gösterir; geri al eski tarih
 * ve saatleri yazar. Metin `moveToastText`: "Görev yarına ertelendi", "3 görev yarına taşındı", "Görev bugüne alındı".
 * Kaydetme iyimserdir: sunucu hatasını veri katmanı "Tekrar dene"li bildirimle duyurur; burada yalnız yerel hata
 * (geçersiz tarih, internet yok) sayılır, kısmi hatada yalnız taşınanlar geri alınır. Sonuç: taşınan görev sayısı.
 */
function useMoveTasksWithToast(saveTask: SaveTask) {
  const toast = useOptionalToast();

  return useCallback(
    (targets: AppTask[], plan: MovePlan): Promise<number> => {
      const attempt = async (open: AppTask[]): Promise<number> => {
        if (open.length === 0) return 0;
        const todayKey = getTodayDateKey();
        const planned = open.map((task) => ({ task, values: plan(task) }));
        // Önceki günden bugüne alma erteleme değildir; hata metni "taşınamadı" der.
        const intent = (values: TaskFormValues) => (values.dueDate <= todayKey ? "move" : "postpone");
        // Yazmalar veri katmanının sırasından geçer; liste yalnız sonuncudan sonra yeniden okunur.
        const results = await Promise.all(
          planned.map(({ task, values }) => saveTask(values, task.id, { intent: intent(values) })),
        );
        const moved = planned.filter((_, index) => results[index].ok);
        if (moved.length === 0) {
          toast?.showToast({
            text: taskFailureToastText(intent(planned[0].values), undefined, open.length),
            kind: "error",
            onRetry: () => void attempt(open),
          });
          return 0;
        }
        // Geri al eski değerleri yazar (görev detayındaki ertelemenin geri alması gibi); sunucu hatasını veri katmanı duyurur.
        const undo = () =>
          void Promise.all(moved.map(({ task }) => saveTask(taskToFormValues(task), task.id))).then((undone) => {
            const failed = undone.filter((result) => !result.ok).length;
            if (failed) toast?.showToast({ text: taskFailureToastText("update", undefined, failed), kind: "error" });
          });
        const text = moveToastText(moved[0].values.dueDate, todayKey, moved.length, open.length);
        toast?.showToast({ text, kind: "calendar", onUndo: undo });
        return moved.length;
      };
      return attempt(targets.filter(isOpenTask));
    },
    [saveTask, toast],
  );
}

/**
 * Görevleri bir gün sonraya taşır (her görev kendi tarihinden +1 gün; odak kartındaki "Yarına ertele", Kaçırılanlar'ın
 * toplu taşıması, Lumi önerisi). Tek görevde "Görev yarına ertelendi", birden çokta "N görev yarına taşındı".
 */
export function usePostponeTasks(saveTask: SaveTask) {
  const move = useMoveTasksWithToast(saveTask);
  return useCallback(
    (targets: AppTask[]) =>
      move(targets, (task) => ({ ...taskToFormValues(task), dueDate: addDaysToDateKey(task.dueDate, 1) })),
    [move],
  );
}

/**
 * Görevleri verilen güne taşır ("Dünden kalanlar": bugüne ya da yarına; "Günü kapat": yarına). `times` verilen
 * görevlerin saati de değişir (bugüne alınırken saati geçmiş olanlar, `todaySlots`); diğerleri saatini korur.
 */
export function useMoveTasksToDay(saveTask: SaveTask) {
  const move = useMoveTasksWithToast(saveTask);
  return useCallback(
    (targets: AppTask[], dateKey: string, times?: Map<string, { startTime: string; endTime: string }>) =>
      move(targets, (task) => ({ ...taskToFormValues(task), dueDate: dateKey, ...(times?.get(task.id) ?? {}) })),
    [move],
  );
}

type DropTask = (taskId: string) => TaskDrop;
type RestoreTask = (task: AppTask) => Promise<MutationResult<void>>;

/**
 * "Bırak" (Dünden kalanlar): görevleri siler (görev detayındaki silmeyle aynı arşivleme; iyimser) ve hepsini tek
 * "Geri al"lı toast'la duyurur: "Görev bırakıldı" / "3 görev bırakıldı". Geri al hepsini geri yükler. Sunucu hatasında
 * görev listeye döner ve "Görev silinemedi · Tekrar dene" çıkar; internet yoksa hiçbir şey silinmez, aynı hata toast'ı
 * "Bağlantı yok" der. Sonuç: bırakılan görev sayısı.
 */
export function useDropTasks(dropTask: DropTask, restoreTask: RestoreTask) {
  const toast = useOptionalToast();

  return useCallback(
    (targets: AppTask[]): number => {
      const restoreAll = (tasks: AppTask[]) =>
        void Promise.all(tasks.map((task) => restoreTask(task))).then((results) => {
          const failed = tasks.filter((_, index) => !results[index].ok);
          if (failed.length === 0) return;
          toast?.showToast({
            text: taskFailureToastText("restore", undefined, failed.length),
            kind: "error",
            onRetry: () => restoreAll(failed),
          });
        });

      const run = (list: AppTask[]): number => {
        if (list.length === 0) return 0;
        const handles = list.map((target) => ({ target, ...dropTask(target.id) }));
        const dropped = handles.flatMap((handle) => (handle.task ? [{ ...handle, task: handle.task }] : []));
        if (dropped.length === 0) {
          toast?.showToast({
            text: taskFailureToastText("delete", undefined, list.length),
            kind: "error",
            onRetry: () => void run(list),
          });
          return 0;
        }
        toast?.showToast({
          text: dropped.length > 1 ? `${dropped.length} görev bırakıldı` : "Görev bırakıldı",
          kind: "delete",
          onUndo: () => {
            // Geri yükleme iyimser: görevler hemen döner, onay da hemen çıkar (hata gelirse yerini hata toast'ı alır).
            toast?.showToast({
              text: dropped.length > 1 ? `${dropped.length} görev geri yüklendi` : "Görev geri yüklendi",
              kind: "done",
              short: true,
            });
            restoreAll(dropped.map((handle) => handle.task));
          },
        });
        // Sunucu silmeyi reddederse görev listeye zaten dönmüştür (veri katmanı); burada yalnız duyurulur.
        void Promise.all(dropped.map((handle) => handle.settled)).then((results) => {
          const failed = dropped.filter((_, index) => !results[index].ok).map((handle) => handle.target);
          if (failed.length === 0) return;
          toast?.showToast({
            text: taskFailureToastText("delete", undefined, failed.length),
            kind: "error",
            onRetry: () => void run(failed),
          });
        });
        return dropped.length;
      };
      return run(targets);
    },
    [dropTask, restoreTask, toast],
  );
}

// "Günü kapat" bu cihazda o gün için kapatıldı mı (localStorage; kişisel kolaylık, sunucuya gitmez). Depolama kapalıysa
// yalnız bu oturumda hatırlanır.
const DAY_CLOSED_KEY = "lumimate:day-closed";
const DAY_CLOSED_EVENT = "lumimate:day-closed-changed";
let memoryDayClosed: string | null = null;

function readDayClosed(): string | null {
  try {
    return window.localStorage.getItem(DAY_CLOSED_KEY) ?? memoryDayClosed;
  } catch {
    return memoryDayClosed;
  }
}

function subscribeDayClosed(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(DAY_CLOSED_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(DAY_CLOSED_EVENT, onChange);
  };
}

const getDayClosedServerSnapshot = () => null;

/**
 * "Günü kapat" girişi bugün için kapatıldı mı ve kapatma eylemi. Kalanlar yarına taşınınca ya da "Böyle kalsın" denince
 * giriş o gün bir daha çıkmaz (taşınmayanlar ertesi sabah "Dünden kalanlar"da görünür).
 */
export function useDayClosed(todayKey: string): [closed: boolean, markClosed: () => void] {
  const closedKey = useSyncExternalStore(subscribeDayClosed, readDayClosed, getDayClosedServerSnapshot);
  const markClosed = useCallback(() => {
    memoryDayClosed = todayKey;
    try {
      window.localStorage.setItem(DAY_CLOSED_KEY, todayKey);
    } catch {
      // Depolama kapalı: bellekteki değer bu oturumda yeter.
    }
    window.dispatchEvent(new Event(DAY_CLOSED_EVENT));
  }, [todayKey]);
  return [closedKey === todayKey, markClosed];
}
