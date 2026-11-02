"use client";

import { useEffect, useRef } from "react";
import { useToast } from "@/components/ui/glass";
import type { AppTask } from "@/lib/task-data";
import { TaskNoticeToast } from "./TaskNoticeToast";
import { TaskToastScope } from "./task-toast";

type TaskUndoToastProps = {
  /** useDashboardTasks().deletedTask: silme anında (iyimser) dolar. */
  task: AppTask | null;
  /** useDashboardTasks().undoDeleteTask (ya da hata toast'ı ekleyen sarmalayıcısı). */
  onUndo: () => void | Promise<unknown>;
  /**
   * useDashboardTasks().dismissDeletedTask: toast kapanınca (süre, kapat, geri al ya da yeni toast) duyurulan silmeyle
   * çağrılır; veri katmanı yalnız o silme hâlâ güncelse temizler (eski toast yeni silmeyi düşürmez).
   */
  onDismiss: (task?: AppTask | null) => void;
};

// Her silme bir kez duyurulur: sayfa değişip bileşen yeniden bağlansa da aynı silme toast'ı tekrar çıkmaz.
// deletedTask her silmede yeni nesnedir (geri alıp yeniden silmek yeni nesne üretir).
const announcedDeletions = new WeakSet<AppTask>();

/**
 * "Görev silindi · Geri al" — genel toast sistemine (ToastProvider) bağlanır; görsel öğe render etmez.
 * Bütün silme yolları (detay paneli, liste satırları) bu tek kaynaktan duyurulur. Toast silmeyle aynı anda çıkar
 * (silme iyimser) ve o silmeye bağlıdır: yeni bir işlemin toast'ı yerini alınca bu silmenin "Geri al"ı da biter.
 * "Geri al" görevi hemen geri getirir ve kısa "Görev geri yüklendi" onayı gösterir; geri yükleme sunucuda başarısız
 * olursa görev yeniden kalkar ve sayfanın sarmalayıcısı hata toast'ı gösterir.
 * Kaydetme hatası bildirimlerinin köprüsü (TaskNoticeToast) de buradadır.
 */
export function TaskUndoToast(props: TaskUndoToastProps) {
  return (
    <TaskToastScope>
      <TaskUndoToastBridge {...props} />
      <TaskNoticeToast />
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
      onUndo: () => {
        // Geri yükleme iyimser: görev listeye hemen döner, onay da hemen çıkar (hata gelirse yerini hata toast'ı alır).
        showToast({ text: "Görev geri yüklendi", kind: "done", short: true });
        void undo();
      },
      // Toast gidince bu silmenin geri alınabilirliği biter (sayfa değişmiş olsa da güncel geri çağrı).
      onClose: () => dismissRef.current(task),
    });
  }, [task, showToast]);

  return null;
}
