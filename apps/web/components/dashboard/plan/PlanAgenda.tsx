"use client";

import type { CSSProperties, ReactNode, Ref } from "react";
import { CalendarEventRow } from "@/components/dashboard/calendar/CalendarEventRow";
import { TaskCheckButton } from "@/components/dashboard/day-flow/TaskCheckButton";
import { SolarIcon } from "@/components/icons/solar";
import { PendingMark, pendingA11yLabel } from "@/components/offline/PendingMark";
import { RecurrenceMark } from "@/components/tasks/RecurrenceMark";
import { longDateLabel, relativeDayLabel, shortDateLabel, taskHex, timeRangeLabel } from "@/components/tasks/task-visuals";
import {
  calendarNameOf,
  mergeAgenda,
  type DayEvent,
  type DisplayCalendar,
} from "@/lib/features/calendar/calendar-events-model";
import { recurrenceA11yLabel } from "@/lib/features/tasks/recurrence";
import type { AppTask } from "@/lib/features/tasks/types";
import { usePendingTaskIds } from "@/lib/offline/use-offline";
import { cn } from "@/lib/utils";
import styles from "./plan.module.css";

const noEvents: DayEvent[] = [];
const noCalendars: DisplayCalendar[] = [];

type PlanAgendaProps = {
  dateKey: string;
  todayKey: string;
  /** Saate göre sıralı görevler; null: veri yükleniyor. */
  tasks: AppTask[] | null;
  /** Günün Google Takvim etkinlikleri (salt okunur; görev sayısına girmez). */
  events?: readonly DayEvent[];
  calendars?: readonly DisplayCalendar[];
  /** Etkinlikler yerine gösterilecek sakin not (ör. bağlantı yenilenmeli). */
  calendarNotice?: ReactNode;
  /** Veri yüklenemedi (hata kartı sayfada); "yükleniyor" yerine kısa bilgi gösterilir. */
  unavailable?: boolean;
  onOpenTask: (task: AppTask) => void;
  /** Satırın solundaki daire: tek dokunuşla tamamlar / geri alır ("Geri al"lı toast sayfada). */
  onToggleTask: (task: AppTask) => void;
  onOpenEvent?: (item: DayEvent) => void;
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
 * Google Takvim etkinlikleri aynı kartta: tüm gün olanlar başta, saatliler görevlerle saat sırasıyla; dairenin yerinde
 * takvim karosu taşır, salt okunurdur ve görev sayısına girmez.
 * Kök odaklanabilir (tabIndex -1): silmeden sonra panelin odak dönüş yedeği.
 */
export function PlanAgenda({
  dateKey,
  todayKey,
  tasks,
  events = noEvents,
  calendars = noCalendars,
  calendarNotice,
  unavailable = false,
  onOpenTask,
  onToggleTask,
  onOpenEvent,
  onAddTask,
  style,
  ref,
}: PlanAgendaProps) {
  // Çevrimdışı eklenen ya da tamamlanan görev gönderilene kadar "bekliyor" işareti taşır.
  const pendingIds = usePendingTaskIds();
  const entries = tasks ? mergeAgenda(tasks, onOpenEvent ? events : noEvents) : [];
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
      ) : entries.length === 0 ? (
        <p className={styles.agendaNote}>Planlı görev yok.</p>
      ) : (
        <ul className={cn("glass-card", styles.agendaList)}>
          {entries.map((entry) => {
            if (entry.kind === "event") {
              return (
                <li key={`event:${entry.item.key}`}>
                  <CalendarEventRow
                    item={entry.item}
                    calendarName={calendarNameOf(calendars, entry.item.event.calendarId)}
                    onOpen={(item) => onOpenEvent?.(item)}
                  />
                </li>
              );
            }
            const task = entry.task;
            const done = task.status === "done";
            const pending = pendingIds.has(task.id);
            const dot = <span aria-hidden="true" className={styles.rowDot} style={{ background: taskHex(task) }} />;
            // İki düzen aynı DOM'da, ajanda kartının genişliğine göre (plan.module.css, kapsayıcı sorgusu): dar kartta ad
            // satırın tam genişliğinde, altında "● 09:00 – 10:00 · İş" (takvim etkinliği satırıyla aynı kalıp); geniş
            // kartta solda saat sütunu ve renk noktası, ad yanında. İşaretler dekoratif (aria-hidden), anlamları aria-label'da.
            return (
              <li key={task.id}>
                <div className={styles.rowLine}>
                  <TaskCheckButton task={task} onToggle={onToggleTask} />
                  <button
                    type="button"
                    className={styles.row}
                    onClick={() => onOpenTask(task)}
                    aria-haspopup="dialog"
                    aria-label={`${task.startTime}, ${task.title}${recurrenceA11yLabel(task)}${done ? ", tamamlandı" : ""}${pendingA11yLabel(pending)}. Ayrıntıları aç`}
                  >
                    <span className={styles.rowTime}>{task.startTime}</span>
                    <span className={styles.rowLead}>{dot}</span>
                    <span className={styles.rowBody}>
                      <span className={cn(styles.rowTitle, done && styles.isDone)}>{task.title}</span>
                      <span className={styles.rowMeta}>
                        {dot}
                        <RecurrenceMark task={task} size={13} />
                        <span className={styles.rowMetaText}>
                          {timeRangeLabel(task)} · {task.category}
                        </span>
                        <PendingMark pending={pending} />
                      </span>
                    </span>
                    <span className={styles.rowMarks}>
                      <RecurrenceMark task={task} />
                      <PendingMark pending={pending} />
                    </span>
                    <SolarIcon name="alt-arrow-right" size={16} className={styles.rowChevron} />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {calendarNotice}
    </section>
  );
}
