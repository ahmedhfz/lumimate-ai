"use client";

import { useEffect, useRef } from "react";
import { useToast } from "@/components/ui/glass";
import type { AppTask } from "@/lib/task-data";
import { TaskToastScope } from "./task-toast";

type TaskUndoToastProps = {
  /** useDashboardTasks().deletedTask: silme sunucuda tamamlanınca dolar. */
  task: AppTask | null;
  /** useDashboardTasks().undoDeleteTask */
  onUndo: () => void | Promise<unknown>;
  /** useDashboardTasks().dismissDeletedTask: toast kapanınca (süre, kapat, geri al ya da yeni toast) çağrılır. */
  onDismiss: () => void;
};

// Her silme bir kez duyurulur: sayfa değişip bileşen yeniden bağlansa da aynı silme toast'ı tekrar çıkmaz.
// deletedTask her silmede yeni nesnedir (geri alıp yeniden silmek yeni nesne üretir).
const announcedDeletions = new WeakSet<AppTask>();

/**
 * "Görev silindi · Geri al" — genel toast sistemine (ToastProvider) bağlanır; görsel öğe render etmez.
 * Bütün silme yolları (detay paneli, liste satırları) bu tek kaynaktan duyurulur.
 */
export function TaskUndoToast(props: TaskUndoToastProps) {
  return (
    <TaskToastScope>
      <TaskUndoToastBridge {...props} />
    </TaskToastScope>
  );
}

function TaskUndoToastBridge({ task, onUndo, onDismiss }: TaskUndoToastProps) {
  const { showToast } = useToast();
  const undoRef = useRef(onUndo);
  const dismissRef = useRef(onDismiss);

  useEffect(() => {
    undoRef.current = onUndo;
    dismissRef.current = onDismiss;
  });

  useEffect(() => {
    if (!task || announcedDeletions.has(task)) return;
    announcedDeletions.add(task);
    // Toast gösterildiği andaki geri alma, bu silmeyi geri yükler (sonradan state değişse de).
    const undo = undoRef.current;
    showToast({
      text: "Görev silindi",
      kind: "delete",
      onUndo: () => void undo(),
      // Toast gidince geri alınabilir silme de biter: deletedTask temizlenir (sayfa değişmiş olsa da güncel geri çağrı).
      onClose: () => dismissRef.current(),
    });
  }, [task, showToast]);

  return null;
}
