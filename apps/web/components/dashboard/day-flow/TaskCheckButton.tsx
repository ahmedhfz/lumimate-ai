"use client";

import { SolarIcon } from "@/components/icons/solar";
import type { AppTask } from "@/lib/features/tasks/types";
import { cn } from "@/lib/utils";

/**
 * Listelerdeki tamamlama dairesi (Gün Akışı ızgarası, Plan ajandası): tek dokunuş tamamlar / geri alır (aria-pressed).
 * Tamamlama toast'ı "Geri al" taşır (useToggleTaskWithToast). 28 px görünür daire, dokunma alanı 44 px.
 */
export function TaskCheckButton({
  task,
  onToggle,
  className,
}: {
  task: AppTask;
  onToggle: (task: AppTask) => void;
  className?: string;
}) {
  const done = task.status === "done";
  return (
    <button
      type="button"
      aria-pressed={done}
      aria-label={`${task.title}: ${done ? "tamamlandı, geri al" : "tamamla"}`}
      className={cn("lm-press grid h-[44px] w-[44px] flex-none place-items-center rounded-full", className)}
      onClick={() => onToggle(task)}
    >
      <span
        aria-hidden="true"
        className="box-border grid h-[28px] w-[28px] place-items-center rounded-full text-white"
        style={{
          background: done ? "var(--pri)" : "transparent",
          border: `1.5px solid ${done ? "var(--pri)" : "var(--ink2)"}`,
          transition: "background 300ms ease",
        }}
      >
        <SolarIcon name="check" variant="bold" size={16} style={{ opacity: done ? 1 : 0 }} />
      </span>
    </button>
  );
}
