"use client";

import { X } from "lucide-react";
import { AppTask } from "@/lib/task-data";

type TaskUndoToastProps = {
  task: AppTask | null;
  onUndo: () => void | Promise<void>;
  onDismiss: () => void;
};

export function TaskUndoToast({ task, onUndo, onDismiss }: TaskUndoToastProps) {
  if (!task) return null;

  return (
    <div className="fixed bottom-5 right-5 z-[70] w-[min(360px,calc(100vw-32px))] rounded-[18px] border border-primary/15 bg-white p-3 shadow-[0_18px_54px_rgba(65,40,130,0.18)]">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-ink">Görev silindi</p>
          <p className="mt-0.5 truncate text-xs font-medium text-[#6B6684]">{task.title}</p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Bildirimi kapat"
          className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#7780A0] transition hover:bg-lilac hover:text-primary"
        >
          <X size={16} />
        </button>
      </div>
      <button
        type="button"
        onClick={onUndo}
        className="mt-3 h-10 w-full rounded-[14px] bg-primary-soft text-sm font-semibold text-white shadow-button transition hover:-translate-y-0.5"
      >
        Geri al
      </button>
    </div>
  );
}
