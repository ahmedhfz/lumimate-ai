"use client";

import type { CSSProperties, Ref } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { SectionCaption } from "@/components/ui/glass";
import { longDateLabel, relativeDayLabel, taskHex } from "@/components/tasks/task-visuals";
import type { AppTask } from "@/lib/features/tasks/types";
import { cn } from "@/lib/utils";
import { NBSP, weekdayAccusative, weekdayLong } from "./plan-dates";
import styles from "./plan.module.css";

type PlanAgendaProps = {
  dateKey: string;
  todayKey: string;
  /** Saate göre sıralı görevler; null: veri yükleniyor. */
  tasks: AppTask[] | null;
  /** Veri yüklenemedi (hata kartı sayfada); "yükleniyor" yerine kısa bilgi gösterilir. */
  unavailable?: boolean;
  onOpenTask: (task: AppTask) => void;
  onAddTask: () => void;
  style?: CSSProperties;
  ref?: Ref<HTMLElement>;
};

function countLabel(tasks: AppTask[]) {
  if (tasks.length === 0) return "Planlı görev yok";
  const allDone = tasks.every((task) => task.status === "done");
  return `${tasks.length} görev${allDone ? " · hepsi tamam" : ""}`;
}

function emptyText(dateKey: string, todayKey: string) {
  if (dateKey < todayKey) return "Bu güne ait görev yok.";
  const relative = relativeDayLabel(dateKey, todayKey);
  const target = relative === "Bugün" ? "Bugünü" : relative === "Yarın" ? "Yarını" : weekdayAccusative(dateKey);
  return `Bu gün henüz boş. Lumi'ye "${target} planla" diyebilir ya da görev ekleyebilirsin.`;
}

/**
 * Seçili gün ajandası (P2/P3 "Seçili gün"): başlık (Bugün / Yarın / gün adı), görev satırları (dokununca görev
 * detayı) ve bu güne görev ekleme. Kök odaklanabilir (tabIndex -1): silmeden sonra panelin odak dönüş yedeği.
 */
export function PlanAgenda({ dateKey, todayKey, tasks, unavailable = false, onOpenTask, onAddTask, style, ref }: PlanAgendaProps) {
  const caption = relativeDayLabel(dateKey, todayKey) ?? weekdayLong(dateKey);
  const dateLabel = longDateLabel(dateKey, todayKey);

  return (
    <section
      ref={ref}
      tabIndex={-1}
      aria-labelledby="plan-agenda-title"
      aria-busy={(tasks === null && !unavailable) || undefined}
      className={cn("glass-card lm-rise", styles.agenda)}
      style={style}
    >
      <div className={styles.agendaHead}>
        <div className="min-w-0">
          <SectionCaption>{caption}</SectionCaption>
          <h2 id="plan-agenda-title" className={styles.agendaTitle}>
            {dateLabel}
            {/* P2 başlığı sayıyı içerir ("20 Ekim Salı · 6 görev"); ≥768'de sayı alt satırda (P3). */}
            {tasks ? <span className="md:hidden">{`${NBSP}· ${tasks.length}${NBSP}görev`}</span> : null}
          </h2>
          {/* Veri yokken (yükleniyor / yüklenemedi) sayı satırı yerine aşağıdaki not durumu anlatır. */}
          {tasks ? <p className={styles.agendaCount}>{countLabel(tasks)}</p> : null}
        </div>
        <button
          type="button"
          className="lm-ib lm-hv glass-tint text-lm-pri-text"
          onClick={onAddTask}
          aria-label="Bu güne görev ekle"
          aria-haspopup="dialog"
        >
          <SolarIcon name="add" size={18} />
        </button>
      </div>

      {tasks === null && unavailable ? (
        <p role="status" className={styles.agendaNote}>
          Görevler şu an yüklenemedi.
        </p>
      ) : tasks === null ? (
        // Yükleniyor: diğer ekranlardaki iskelet kalıbı (satır yüksekliğinde soluk çubuklar).
        <div role="status" className="mt-[12px] flex flex-col gap-[6px]">
          <span className="sr-only">Görevler yükleniyor…</span>
          {[0, 1, 2].map((index) => (
            <span key={index} aria-hidden="true" className="block h-[48px] rounded-[12px] bg-lm-track motion-safe:animate-pulse" />
          ))}
        </div>
      ) : tasks.length === 0 ? (
        <p className={styles.agendaNote}>{emptyText(dateKey, todayKey)}</p>
      ) : (
        <ul className={styles.agendaList}>
          {tasks.map((task) => {
            const done = task.status === "done";
            const hex = taskHex(task);
            return (
              <li key={task.id}>
                <button
                  type="button"
                  className={styles.row}
                  onClick={() => onOpenTask(task)}
                  aria-haspopup="dialog"
                  aria-label={`${task.startTime}, ${task.title}${done ? ", tamamlandı" : ""}. Ayrıntıları aç`}
                >
                  <span className={styles.rowTime}>{task.startTime}</span>
                  <span
                    aria-hidden="true"
                    className={styles.rowDot}
                    style={{ background: hex, boxShadow: `0 0 10px ${hex}` }}
                  />
                  <span className={cn(styles.rowTitle, done && styles.isDone)}>{task.title}</span>
                  {done ? <SolarIcon name="check-circle" size={18} color="var(--pri)" /> : null}
                  <SolarIcon name="alt-arrow-right" size={16} className={styles.rowChevron} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
