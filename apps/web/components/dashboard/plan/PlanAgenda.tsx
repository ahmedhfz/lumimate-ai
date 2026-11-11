"use client";

import type { CSSProperties, Ref } from "react";
import { TaskCheckButton } from "@/components/dashboard/day-flow/TaskCheckButton";
import { SolarIcon } from "@/components/icons/solar";
import { PendingMark, pendingA11yLabel } from "@/components/offline/PendingMark";
import { RecurrenceMark } from "@/components/tasks/RecurrenceMark";
import { longDateLabel, relativeDayLabel, shortDateLabel, taskHex } from "@/components/tasks/task-visuals";
import { recurrenceA11yLabel } from "@/lib/features/tasks/recurrence";
import type { AppTask } from "@/lib/features/tasks/types";
import { usePendingTaskIds } from "@/lib/offline/use-offline";
import { cn } from "@/lib/utils";
import styles from "./plan.module.css";

type PlanAgendaProps = {
  dateKey: string;
  todayKey: string;
  /** Saate göre sıralı görevler; null: veri yükleniyor. */
  tasks: AppTask[] | null;
  /** Veri yüklenemedi (hata kartı sayfada); "yükleniyor" yerine kısa bilgi gösterilir. */
  unavailable?: boolean;
  onOpenTask: (task: AppTask) => void;
  /** Satırın solundaki daire: tek dokunuşla tamamlar / geri alır ("Geri al"lı toast sayfada). */
  onToggleTask: (task: AppTask) => void;
  onAddTask: () => void;
  style?: CSSProperties;
  ref?: Ref<HTMLElement>;
};

function countLabel(tasks: AppTask[]) {
  const done = tasks.filter((task) => task.status === "done").length;
  if (done === tasks.length) return `${tasks.length} görev · hepsi tamam`;
  return `${tasks.length} görev${done > 0 ? ` · ${done} tamamlandı` : ""}`;
}

/** "Bugün, 30 Ekim" / "Yarın, 31 Ekim" / "2 Kasım Pazartesi": göreli gün başlığın içinde, üstte ayrı etiket yok. */
function titleLabel(dateKey: string, todayKey: string) {
  const relative = relativeDayLabel(dateKey, todayKey);
  return relative ? `${relative}, ${shortDateLabel(dateKey, todayKey)}` : longDateLabel(dateKey, todayKey);
}

/**
 * Seçili gün ajandası: başlık, görev sayısı ve bu güne görev ekleme zeminde; görev satırları tek kartta, ince
 * çizgilerle ayrılmış (soldaki daire tamamlar, satırın kalanı görev detayını açar; Gün Akışı ızgarasıyla aynı).
 * Kök odaklanabilir (tabIndex -1): silmeden sonra panelin odak dönüş yedeği.
 */
export function PlanAgenda({
  dateKey,
  todayKey,
  tasks,
  unavailable = false,
  onOpenTask,
  onToggleTask,
  onAddTask,
  style,
  ref,
}: PlanAgendaProps) {
  // Çevrimdışı eklenen ya da tamamlanan görev gönderilene kadar "bekliyor" işareti taşır.
  const pendingIds = usePendingTaskIds();
  return (
    <section
      ref={ref}
      tabIndex={-1}
      aria-labelledby="plan-agenda-title"
      aria-busy={(tasks === null && !unavailable) || undefined}
      className={cn("lm-rise", styles.agenda)}
      style={style}
    >
      <div className={styles.agendaHead}>
        <div className="min-w-0">
          <h2 id="plan-agenda-title" className="lm-h2">
            {titleLabel(dateKey, todayKey)}
          </h2>
          {/* Sayı yalnız görev varken; boş, yükleniyor ve yüklenemedi durumunu aşağıdaki gövde anlatır. */}
          {tasks && tasks.length > 0 ? <p className={styles.agendaCount}>{countLabel(tasks)}</p> : null}
        </div>
        <button
          type="button"
          className="lm-ib lm-hv glass-control text-lm-pri-text"
          onClick={onAddTask}
          aria-label="Bu güne görev ekle"
          aria-haspopup="dialog"
        >
          <SolarIcon name="add" size={18} />
        </button>
      </div>

      {tasks === null && unavailable ? (
        <p role="status" className={styles.agendaNote}>
          Görevler yüklenemedi.
        </p>
      ) : tasks === null ? (
        // Yükleniyor: diğer ekranlardaki iskelet kalıbı (satır yüksekliğinde soluk çubuklar).
        <div role="status" className={cn("glass-card", styles.agendaSkeleton)}>
          <span className="sr-only">Görevler yükleniyor…</span>
          {[0, 1, 2].map((index) => (
            <span key={index} aria-hidden="true" className="block h-[48px] rounded-[12px] bg-lm-track motion-safe:animate-pulse" />
          ))}
        </div>
      ) : tasks.length === 0 ? (
        <p className={styles.agendaNote}>Planlı görev yok.</p>
      ) : (
        <ul className={cn("glass-card", styles.agendaList)}>
          {tasks.map((task) => {
            const done = task.status === "done";
            return (
              <li key={task.id}>
                <div className={styles.rowLine}>
                  <TaskCheckButton task={task} onToggle={onToggleTask} />
                  <button
                    type="button"
                    className={styles.row}
                    onClick={() => onOpenTask(task)}
                    aria-haspopup="dialog"
                    aria-label={`${task.startTime}, ${task.title}${recurrenceA11yLabel(task)}${done ? ", tamamlandı" : ""}${pendingA11yLabel(pendingIds.has(task.id))}. Ayrıntıları aç`}
                  >
                    <span className={styles.rowTime}>{task.startTime}</span>
                    <span aria-hidden="true" className={styles.rowDot} style={{ background: taskHex(task) }} />
                    <span className={cn(styles.rowTitle, done && styles.isDone)}>{task.title}</span>
                    <RecurrenceMark task={task} />
                    <PendingMark pending={pendingIds.has(task.id)} />
                    <SolarIcon name="alt-arrow-right" size={16} className={styles.rowChevron} />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
