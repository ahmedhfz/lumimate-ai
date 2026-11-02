"use client";

import { useState } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { taskHex, timeRangeLabel } from "@/components/tasks/task-visuals";
import { Button, Sheet } from "@/components/ui/glass";
import type { AppTask } from "@/lib/features/tasks/types";

type MissedTasksSheetProps = {
  open: boolean;
  /** Süresi geçmiş açık görevler (missedTasks), saat sırasıyla. */
  tasks: AppTask[];
  onClose: () => void;
  /** Satıra dokununca görev detayı (panel kapanır, detay açılır). */
  onOpenTask: (task: AppTask) => void;
  /** Hepsini bir gün sonraya taşı; sonuç toast'la bildirilir. */
  onPostponeAll: () => void;
  /** Taşıma sürüyor. */
  busy: boolean;
};

/**
 * "Kaçırılanlar" paneli (Bugün): süresi geçmiş açık görevler. Satır görevi açar (tamamla, düzenle, ertele detayda);
 * altta toplu "Yarına taşı" ("Geri al"lı toast).
 */
export function MissedTasksSheet({ open, tasks, onClose, onOpenTask, onPostponeAll, busy }: MissedTasksSheetProps) {
  // Liste boşalınca (hepsi taşındı ya da tamamlandı) panel kapanır; kapanış geçişi sürerken son liste görünür kalır.
  const [shown, setShown] = useState(tasks);
  if (tasks.length > 0 && shown !== tasks) setShown(tasks);
  const list = tasks.length > 0 ? tasks : shown;
  const count = list.length;
  return (
    <Sheet open={open && tasks.length > 0} onClose={onClose} title={`Kaçırılanlar · ${count}`}>
      <ul className="m-0 flex list-none flex-col gap-[8px] p-0">
        {list.map((task) => {
          const hex = taskHex(task);
          return (
            <li key={task.id}>
              <button
                type="button"
                className="glass-tint lm-press lm-hv flex min-h-[60px] w-full items-center gap-[12px] rounded-[18px] px-[14px] py-[8px] text-left text-lm-ink"
                aria-haspopup="dialog"
                aria-label={`${task.title}, ${timeRangeLabel(task, "–")}, ${task.category}. Ayrıntıları aç`}
                onClick={() => onOpenTask(task)}
              >
                <span
                  aria-hidden="true"
                  className="h-[10px] w-[10px] flex-none rounded-full"
                  style={{ background: hex, boxShadow: `0 0 10px ${hex}` }}
                />
                <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
                  <span className="truncate text-lm-body font-semibold">{task.title}</span>
                  <span className="lm-mut truncate text-lm-footnote font-medium">
                    {timeRangeLabel(task, "–")} · {task.category}
                  </span>
                </span>
                <SolarIcon name="alt-arrow-right" size={16} className="opacity-60" />
              </button>
            </li>
          );
        })}
      </ul>
      <Button fullWidth className="mt-[16px]" loading={busy} onClick={onPostponeAll}>
        {count > 1 ? "Hepsini yarına taşı" : "Yarına taşı"}
      </Button>
    </Sheet>
  );
}
