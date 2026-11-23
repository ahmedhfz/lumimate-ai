"use client";

import { useState } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { OnlineRequiredNote } from "@/components/offline/PendingMark";
import { taskHex, timeRangeLabel } from "@/components/tasks/task-visuals";
import { Button, LiquidTube, Sheet } from "@/components/ui/glass";
import type { AppTask } from "@/lib/features/tasks/types";
import { cn } from "@/lib/utils";
import { closeDayPreselected, type CloseDayModel } from "./carryover-model";

type CloseDaySheetProps = {
  open: boolean;
  model: CloseDayModel;
  /** Europe/Istanbul dakikası: açılışta saati gelmiş görevler seçili gelir (closeDayPreselected). */
  nowMinutes: number | null;
  /** İnternet var ve oturum geçerli (useCanWriteOnline): değilse taşıma devre dışı, altta not. */
  canWrite: boolean;
  onClose: () => void;
  /** Seçilenleri yarına taşı (saat korunur); "Geri al"lı toast sayfada. Gün bu cihazda kapanır. */
  onMove: (tasks: AppTask[]) => void;
  /** "Böyle kalsın": hiçbir şey taşınmaz, gün kapanır; kalanlar ertesi sabah "Dünden kalanlar"da görünür. */
  onKeep: () => void;
};

/**
 * "Günü kapat" paneli (Bugün, akşam ya da ?close=day): günün kısa özeti (kaç görev bitti; cam tüpte) ve bugünün açık
 * tekrarsız görevleri. Saati gelmiş olanlar seçili gelir: tek dokunuş onları yarına taşır; seçilmeyen görev bugünde
 * kalır. Tekrarlayan görev taşınmaz (kaçan tekrar birikmez). Seçim kutusu kare ve nötrdür: listelerdeki yuvarlak
 * tamamlama dairesiyle karışmaz.
 */
export function CloseDaySheet({ open, model, nowMinutes, canWrite, onClose, onMove, onKeep }: CloseDaySheetProps) {
  const { movable, recurringCount, doneCount, totalCount } = model;
  // Seçim her açılışta yeniden kurulur (saati gelmiş görevler); panel açıkken eklenen görev seçili gelmez.
  const [wasOpen, setWasOpen] = useState(open);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(
    () => new Set(closeDayPreselected(movable, nowMinutes).map((task) => task.id)),
  );
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setChosen(new Set(closeDayPreselected(movable, nowMinutes).map((task) => task.id)));
  }

  const selected = movable.filter((task) => chosen.has(task.id));
  const toggle = (task: AppTask) =>
    setChosen((current) => {
      const next = new Set(current);
      if (next.has(task.id)) next.delete(task.id);
      else next.add(task.id);
      return next;
    });

  const moveLabel =
    selected.length === movable.length
      ? movable.length > 1
        ? "Hepsini yarına taşı"
        : "Yarına taşı"
      : selected.length === 0
        ? "Yarına taşı"
        : `${selected.length} görevi yarına taşı`;
  const percent = totalCount ? Math.round((doneCount / totalCount) * 100) : 0;

  return (
    <Sheet open={open} onClose={onClose} title="Günü kapat">
      {doneCount > 0 ? (
        // Günün kısa özeti: biten görevler cam tüpte (süs; değeri yanındaki metin söyler).
        <div className="mb-[14px] flex items-center gap-[12px] px-[4px]">
          <LiquidTube orientation="horizontal" value={percent} tone="pri" shine className="h-[12px] w-[64px]" />
          <p className="m-0 text-lm-body font-medium text-lm-ink">Bugün {doneCount} görev bitti</p>
        </div>
      ) : null}

      {movable.length > 0 ? (
        <>
          <p className="lm-cap mb-[4px] px-[4px]">Yarına taşınacaklar</p>
          <ul className="m-0 list-none p-0">
            {movable.map((task, index) => {
              const checked = chosen.has(task.id);
              return (
                <li key={task.id} className={cn(index > 0 && "border-t border-[var(--line)]")}>
                  <label className="lm-hv -mx-[6px] flex min-h-[56px] cursor-pointer items-center gap-[12px] rounded-[12px] px-[6px] py-[8px] text-lm-ink">
                    <input
                      type="checkbox"
                      className="peer sr-only"
                      checked={checked}
                      onChange={() => toggle(task)}
                    />
                    <span
                      aria-hidden="true"
                      className={cn(
                        "flex h-[24px] w-[24px] flex-none items-center justify-center rounded-[7px] border-[1.5px] transition-colors duration-200",
                        "peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--pri)]",
                        checked
                          ? "border-transparent bg-[var(--ink)] text-[var(--bg1)]"
                          : // Boş kutunun kenarı ince çizgiden koyudur (bileşen kontrastı 3:1).
                            "border-[var(--ink3)] bg-transparent text-transparent",
                      )}
                    >
                      <SolarIcon name="check" size={14} />
                    </span>
                    <span aria-hidden="true" className="h-[8px] w-[8px] flex-none rounded-full" style={{ background: taskHex(task) }} />
                    <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
                      <span className="line-clamp-2 break-words text-lm-body font-semibold">{task.title}</span>
                      <span className="lm-mut truncate text-lm-footnote font-medium">
                        {timeRangeLabel(task, "–")} · {task.category}
                      </span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <p className="lm-cap px-[4px]">Taşınacak açık görev kalmadı.</p>
      )}

      {recurringCount > 0 ? (
        <p className="lm-cap mt-[10px] flex items-start gap-[6px] px-[4px]">
          <SolarIcon name="repeat" size={14} className="mt-[2px]" />
          <span className="min-w-0">Tekrarlayan görevler taşınmaz; sıradaki günlerinde yeniden gelir.</span>
        </p>
      ) : null}

      {movable.length > 0 ? (
        // Metin düğme birincil düğmeye yapışmasın (yanlış dokunma payı): araya 10 px.
        <div className="mt-[16px] flex flex-col items-center gap-[10px]">
          <Button fullWidth disabled={!canWrite || selected.length === 0} onClick={() => onMove(selected)}>
            {moveLabel}
          </Button>
          <Button variant="ghost" className="text-lm-ink2" onClick={onKeep}>
            Böyle kalsın
          </Button>
        </div>
      ) : null}
      {!canWrite && movable.length > 0 ? (
        <OnlineRequiredNote className="mt-[4px] justify-center" text="Taşımak için internet gerekli" />
      ) : null}
    </Sheet>
  );
}
