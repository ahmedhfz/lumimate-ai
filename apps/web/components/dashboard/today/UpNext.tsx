"use client";

import Link from "next/link";
import type { AppTask } from "@/lib/features/tasks/types";
import { SolarIcon } from "@/components/icons/solar";
import { taskHex } from "@/components/tasks/task-visuals";
import { dayFlowHref } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { etaLabel } from "./today-model";
import styles from "./today.module.css";

type UpNextProps = {
  /** Odak dışındaki açık görevler, saat sırasıyla. */
  tasks: AppTask[];
  nowMinutes: number | null;
  loading: boolean;
  onOpenTask: (task: AppTask) => void;
};

/** 768 px ve üstünde listelenen en fazla satır (P3: 3 satır; kolonlar "Günün ilerlemesi" kartıyla dengede kalır). */
const LIST_LIMIT = 3;

/**
 * "Sonra · N" ve "Tümünü gör" (→ Gün Akışı). Mobilde (P2) önde sıradaki görev, arkasında en fazla iki dekoratif
 * plaka (deste); 768 px ve üstünde (P3) ilk üç açık görev liste, kalanlar "N görev daha" ile Gün Akışı'nda.
 * Başlıktaki sayı her zaman toplamdır. Satıra dokununca görev detayı açılır.
 */
export function UpNext({ tasks, nowMinutes, loading, onOpenTask }: UpNextProps) {
  const next = tasks[0];
  const plates = tasks.slice(1, 3);
  const deckHeight = 68 + plates.length * 10;
  const listed = tasks.slice(0, LIST_LIMIT);
  const moreCount = tasks.length - listed.length;

  return (
    <section
      aria-label="Sonraki görevler"
      className="lm-rise mt-d-18 flex flex-col gap-[8px] md:mt-0 md:gap-[12px]"
      style={{ animationDelay: "240ms" }}
    >
      <div className="flex items-center justify-between gap-[10px]">
        <h2 className="glass-card m-0 rounded-full px-[12px] py-[6px] text-[15px] font-[650]">
          Sonra <span className="lm-mut font-medium">· {loading ? "…" : tasks.length}</span>
        </h2>
        <Link
          href={dayFlowHref}
          className="lm-btn2 glass-control lm-hv gap-[2px] pl-[16px] pr-[12px] font-[650] text-[var(--pri-text)] md:gap-[4px]"
        >
          Tümünü gör
          <SolarIcon name="alt-arrow-right" size={16} />
        </Link>
      </div>

      {loading ? (
        <div aria-hidden="true" className="glass-card h-[68px] rounded-[22px] motion-safe:animate-pulse md:h-[72px]" />
      ) : next ? (
        <>
          {/* Mobil deste */}
          <div className={cn(styles.deck, "md:hidden")} style={{ height: deckHeight }}>
            {plates.map((task, index) => {
              const depth = index + 1;
              return (
                <span
                  key={task.id}
                  aria-hidden="true"
                  className={cn("glass-card", styles.deckPlate)}
                  style={{
                    top: depth * 10,
                    zIndex: 30 - depth,
                    transform: `scale(${1 - depth * 0.045})`,
                    opacity: 1 - depth * 0.12,
                  }}
                />
              );
            })}
            <UpNextRow
              task={next}
              nowMinutes={nowMinutes}
              onOpen={onOpenTask}
              className="absolute left-0 top-0 z-30 h-[68px] w-full px-[calc(12px*var(--dS))] pl-[calc(16px*var(--dS))]"
            />
          </div>
          {/* 768 px ve üstü: liste */}
          <ul className="m-0 hidden list-none flex-col gap-[12px] p-0 md:flex">
            {listed.map((task, index) => (
              <li key={task.id} className="lm-rise" style={{ animationDelay: `${220 + index * 50}ms` }}>
                <UpNextRow
                  task={task}
                  nowMinutes={nowMinutes}
                  onOpen={onOpenTask}
                  wide
                  className="min-h-[72px] w-full py-[calc(10px*var(--dS))] pl-[calc(18px*var(--dS))] pr-[calc(14px*var(--dS))]"
                />
              </li>
            ))}
            {moreCount > 0 ? (
              <li className="lm-rise flex justify-center" style={{ animationDelay: `${220 + listed.length * 50}ms` }}>
                <Link
                  href={dayFlowHref}
                  aria-label={`${moreCount} görev daha: Gün Akışı'nda gör`}
                  className="lm-btn2 glass-control lm-hv gap-[4px] pl-[16px] pr-[12px] font-[650] text-[var(--pri-text)]"
                >
                  {moreCount} görev daha
                  <SolarIcon name="alt-arrow-right" size={16} />
                </Link>
              </li>
            ) : null}
          </ul>
        </>
      ) : (
        <p className="glass-card lm-mut m-0 rounded-[22px] px-[calc(16px*var(--dS))] py-[calc(15px*var(--dS))] text-[14px] font-medium leading-5">
          Sırada başka görev yok.
        </p>
      )}
    </section>
  );
}

function UpNextRow({
  task,
  nowMinutes,
  onOpen,
  wide = false,
  className,
}: {
  task: AppTask;
  nowMinutes: number | null;
  onOpen: (task: AppTask) => void;
  wide?: boolean;
  className?: string;
}) {
  const hex = taskHex(task);
  const eta = nowMinutes === null ? "" : etaLabel(task, nowMinutes);

  return (
    <button
      type="button"
      className={cn(
        "glass-card lm-press lm-hv flex items-center gap-[12px] rounded-[22px] text-left text-lm-ink",
        className,
      )}
      aria-label={`${task.title}, ${task.startTime}, ${task.category}${eta ? `, ${eta}` : ""}. Ayrıntıları aç`}
      onClick={() => onOpen(task)}
    >
      <span
        aria-hidden="true"
        className="h-[10px] w-[10px] flex-none rounded-full"
        style={{ background: hex, boxShadow: `0 0 10px ${hex}` }}
      />
      {wide ? (
        <>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-[15px] font-semibold leading-5">{task.title}</span>
            <span className="lm-mut mt-[2px] truncate text-[13px] font-medium leading-[18px]">
              {task.startTime} · {task.category}
            </span>
          </span>
          {eta ? <span className="lm-mut flex-none text-[12px] font-semibold">{eta}</span> : null}
        </>
      ) : (
        <span className="block min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold leading-5">{task.title}</span>
          <span className="mt-[2px] flex items-baseline gap-[10px]">
            <span className="lm-mut min-w-0 flex-1 truncate text-[13px] font-medium leading-[18px]">
              {task.startTime} · {task.category}
            </span>
            {eta ? (
              <span className="lm-mut flex-none whitespace-nowrap text-[12px] font-semibold leading-[18px]">{eta}</span>
            ) : null}
          </span>
        </span>
      )}
      <SolarIcon name="alt-arrow-right" size={16} className="opacity-60" />
    </button>
  );
}
