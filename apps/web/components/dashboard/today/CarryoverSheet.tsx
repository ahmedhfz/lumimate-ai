"use client";

import { useEffect, useRef, useState } from "react";
import { OnlineRequiredNote } from "@/components/offline/PendingMark";
import { taskHex, timeRangeLabel } from "@/components/tasks/task-visuals";
import { Button, Sheet } from "@/components/ui/glass";
import type { AppTask } from "@/lib/features/tasks/types";
import { cn } from "@/lib/utils";
import { carryoverDayLabel, carryoverTitle } from "./carryover-model";

type CarryoverSheetProps = {
  open: boolean;
  /** Dünden kalanlar (selectCarryoverTasks): en yakın gün önce. */
  tasks: AppTask[];
  todayKey: string;
  /** İnternet var ve oturum geçerli (useCanWriteOnline): değilse eylemler devre dışı, altta not. */
  canWrite: boolean;
  onClose: () => void;
  /** Satırın adına dokununca görev detayı (panel kapanır, detay açılır). */
  onOpenTask: (task: AppTask) => void;
  /** Bugüne al (saati geçmişse sıradaki boş yarım saate); "Geri al"lı toast sayfada. */
  onBringToToday: (tasks: AppTask[]) => void;
  /** Yarına taşı (saat korunur). */
  onMoveToTomorrow: (tasks: AppTask[]) => void;
  /** Bırak: görev silinir (arşiv); tek "Geri al"lı toast. */
  onDrop: (tasks: AppTask[]) => void;
};

const rowAction = "lm-btn2 glass-tint lm-hv flex-auto px-[12px] text-lm-footnote";

/**
 * "Dünden kalanlar" paneli (Bugün): önceki 7 günden açık kalan tekrarsız görevler. Her satırda tek dokunuşluk "Bugüne al",
 * "Yarına taşı" ve "Bırak"; iki ve daha çok görevde altta aynı eylemler hepsi için. Her eylem "Geri al"lı toast gösterir.
 * Dil yargısızdır: uyarı rengi, "gecikti" sözü ya da sayaç yok. Liste boşalınca panel kapanır.
 */
export function CarryoverSheet({
  open,
  tasks,
  todayKey,
  canWrite,
  onClose,
  onOpenTask,
  onBringToToday,
  onMoveToTomorrow,
  onDrop,
}: CarryoverSheetProps) {
  // Liste boşalınca panel kapanır; kapanış geçişi sürerken son liste görünür kalır.
  const [shown, setShown] = useState(tasks);
  if (tasks.length > 0 && shown !== tasks) setShown(tasks);
  const list = tasks.length > 0 ? tasks : shown;
  const listRef = useRef<HTMLUListElement>(null);

  // Satır eylemiyle satır kalkınca odak body'ye düşer: kalan ilk satıra taşınır (klavye ve ekran okuyucu yerini kaybetmez).
  useEffect(() => {
    const listElement = listRef.current;
    if (!open || !listElement) return;
    const active = document.activeElement;
    if (active && active !== document.body && active.isConnected) return;
    listElement.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
  }, [open, list.length]);

  const many = list.length > 1;

  return (
    <Sheet open={open && tasks.length > 0} onClose={onClose} title={carryoverTitle(list, todayKey)}>
      <ul ref={listRef} className="m-0 list-none p-0">
        {list.map((task, index) => {
          const meta = `${carryoverDayLabel(task.dueDate, todayKey)} · ${timeRangeLabel(task, "–")} · ${task.category}`;
          return (
            <li key={task.id} className={cn("py-[10px]", index > 0 && "border-t border-[var(--line)]")}>
              <button
                type="button"
                className="lm-hv -mx-[6px] flex min-h-[44px] w-[calc(100%+12px)] items-center gap-[12px] rounded-[12px] px-[6px] text-left text-lm-ink"
                aria-haspopup="dialog"
                aria-label={`${task.title}, ${meta}. Ayrıntıları aç`}
                onClick={() => onOpenTask(task)}
              >
                <span aria-hidden="true" className="h-[8px] w-[8px] flex-none rounded-full" style={{ background: taskHex(task) }} />
                <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
                  <span className="line-clamp-2 break-words text-lm-body font-semibold">{task.title}</span>
                  <span className="lm-mut truncate text-lm-footnote font-medium">{meta}</span>
                </span>
              </button>
              {/* Eylemler arası 8 px: komşu düğmeye yanlış dokunma payı. */}
              <div className="mt-[8px] flex gap-[8px] pl-[20px]">
                <button
                  type="button"
                  className={rowAction}
                  aria-label={`${task.title}: bugüne al`}
                  disabled={!canWrite}
                  onClick={() => onBringToToday([task])}
                >
                  Bugüne al
                </button>
                <button
                  type="button"
                  className={rowAction}
                  aria-label={`${task.title}: yarına taşı`}
                  disabled={!canWrite}
                  onClick={() => onMoveToTomorrow([task])}
                >
                  Yarına taşı
                </button>
                <button
                  type="button"
                  className={cn(rowAction, "text-lm-ink2")}
                  aria-label={`${task.title}: bırak (görev silinir)`}
                  disabled={!canWrite}
                  onClick={() => onDrop([task])}
                >
                  Bırak
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {many ? (
        <div className="mt-[14px] flex flex-col gap-[8px]">
          <Button fullWidth disabled={!canWrite} onClick={() => onBringToToday(list)}>
            Hepsini bugüne al
          </Button>
          <div className="flex flex-wrap gap-[8px]">
            <Button variant="tint" className="flex-1 basis-[150px]" disabled={!canWrite} onClick={() => onMoveToTomorrow(list)}>
              Hepsini yarına taşı
            </Button>
            <Button variant="tint" className="flex-1 basis-[150px] text-lm-ink2" disabled={!canWrite} onClick={() => onDrop(list)}>
              Hepsini bırak
            </Button>
          </div>
        </div>
      ) : null}
      {!canWrite ? (
        <OnlineRequiredNote className="mt-[12px] justify-center" text="Taşımak ve bırakmak için internet gerekli" />
      ) : null}
    </Sheet>
  );
}
