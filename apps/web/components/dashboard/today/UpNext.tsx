"use client";

import Link from "next/link";
import type { AppTask } from "@/lib/features/tasks/types";
import { SolarIcon } from "@/components/icons/solar";
import { PendingMark, pendingA11yLabel } from "@/components/offline/PendingMark";
import { RecurrenceMark } from "@/components/tasks/RecurrenceMark";
import { taskHex } from "@/components/tasks/task-visuals";
import { recurrenceA11yLabel } from "@/lib/features/tasks/recurrence";
import { dayFlowHref } from "@/lib/navigation";
import { usePendingTaskIds } from "@/lib/offline/use-offline";
import { cn } from "@/lib/utils";
import { etaLabel } from "./today-model";

type UpNextProps = {
  /** Odak dışındaki açık görevler, saat sırasıyla. */
  tasks: AppTask[];
  nowMinutes: number | null;
  loading: boolean;
  onOpenTask: (task: AppTask) => void;
};

/** Listelenen en fazla satır; kalanlar "N görev daha" ile Gün Akışı'nda. */
const LIST_LIMIT = 3;

/**
 * "Sonra N" ve "Tümünü gör" (→ Gün Akışı). İlk üç açık görev tek kartta, ince çizgilerle ayrılmış satırlar olarak
 * listelenir; kalanlar kartın altındaki "N görev daha" satırıyla Gün Akışı'na gider. Başlıktaki sayı toplamdır.
 * Satıra dokununca görev detayı açılır. Sırada açık görev kalmadıysa (hepsi bitti ya da kaçırıldı) boş "Sonra 0"
 * bölümü çizilmez; yalnız Gün Akışı'na giden sakin bağlantı kalır (günün akışı oradan görülür).
 */
export function UpNext({ tasks, nowMinutes, loading, onOpenTask }: UpNextProps) {
  const listed = tasks.slice(0, LIST_LIMIT);
  const moreCount = tasks.length - listed.length;

  if (!loading && tasks.length === 0) {
    return (
      <div className="lm-rise flex justify-center" style={{ animationDelay: "240ms" }}>
        <Link
          href={dayFlowHref}
          className="inline-flex min-h-[44px] items-center gap-[2px] rounded-[10px] px-[8px] text-lm-footnote font-medium text-[var(--pri-text)]"
        >
          Gün Akışı&apos;nda gör
          <SolarIcon name="alt-arrow-right" size={15} />
        </Link>
      </div>
    );
  }

  return (
    <section
      aria-label="Sonraki görevler"
      className="lm-rise flex flex-col gap-[10px]"
      style={{ animationDelay: "240ms" }}
    >
      <div className="flex min-h-[32px] items-center justify-between gap-[10px] px-[4px]">
        <h2 className="lm-h2">
          Sonra <span className="ml-[2px] font-medium text-lm-ink2">{loading ? "…" : tasks.length}</span>
        </h2>
        <Link
          href={dayFlowHref}
          className="-mr-[6px] inline-flex min-h-[44px] items-center gap-[2px] rounded-[10px] px-[6px] text-lm-footnote font-medium text-[var(--pri-text)]"
        >
          Tümünü gör
          <SolarIcon name="alt-arrow-right" size={15} />
        </Link>
      </div>

      {loading ? (
        <div aria-hidden="true" className="glass-card h-[128px] rounded-[20px] motion-safe:animate-pulse" />
      ) : listed.length > 0 ? (
        <ul className="glass-card m-0 list-none overflow-hidden rounded-[20px] p-0">
          {listed.map((task, index) => (
            <li key={task.id} className={cn(index > 0 && "border-t border-[var(--line)]")}>
              <UpNextRow task={task} nowMinutes={nowMinutes} onOpen={onOpenTask} />
            </li>
          ))}
          {moreCount > 0 ? (
            <li className="border-t border-[var(--line)]">
              <Link
                href={dayFlowHref}
                aria-label={`${moreCount} görev daha: Gün Akışı'nda gör`}
                className="flex min-h-[46px] items-center justify-center gap-[2px] text-lm-footnote font-medium text-lm-ink2 transition-colors duration-200 hover:bg-[var(--tint)]"
              >
                {moreCount} görev daha
                <SolarIcon name="alt-arrow-right" size={14} />
              </Link>
            </li>
          ) : null}
        </ul>
      ) : null}
    </section>
  );
}

function UpNextRow({
  task,
  nowMinutes,
  onOpen,
}: {
  task: AppTask;
  nowMinutes: number | null;
  onOpen: (task: AppTask) => void;
}) {
  const eta = nowMinutes === null ? "" : etaLabel(task, nowMinutes);
  // Çevrimdışı eklenen görev gönderilene kadar "bekliyor" işareti taşır.
  const pending = usePendingTaskIds().has(task.id);

  return (
    <button
      type="button"
      className="lm-press flex min-h-[62px] w-full items-center gap-[12px] px-d-16 py-d-10 text-left text-lm-ink transition-colors duration-200 hover:bg-[var(--tint)]"
      aria-label={`${task.title}, ${task.startTime}, ${task.category}${recurrenceA11yLabel(task)}${pendingA11yLabel(pending)}${eta ? `, ${eta}` : ""}. Ayrıntıları aç`}
      onClick={() => onOpen(task)}
    >
      <span aria-hidden="true" className="h-[8px] w-[8px] flex-none rounded-full" style={{ background: taskHex(task) }} />
      {/* Ad satırın tam genişliğini alır (en fazla iki satır); kalan süre alt satırın sağında. */}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="line-clamp-2 break-words text-lm-body font-semibold">{task.title}</span>
        <span className="lm-mut mt-[2px] flex min-w-0 items-center gap-[4px] text-lm-footnote font-medium">
          <RecurrenceMark task={task} size={13} />
          <span className="truncate">
            {task.startTime} · {task.category}
          </span>
          <PendingMark pending={pending} />
          {eta ? <span className="ml-auto flex-none whitespace-nowrap pl-[8px]">{eta}</span> : null}
        </span>
      </span>
      <SolarIcon name="alt-arrow-right" size={15} className="flex-none opacity-40" />
    </button>
  );
}
