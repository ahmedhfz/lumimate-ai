"use client";

import Link from "next/link";
import { useMemo } from "react";
import { SolarIcon } from "@/components/icons/solar";
import {
  calendarNameOf,
  todayEventsView,
  type DayEvent,
  type DisplayCalendar,
} from "@/lib/features/calendar/calendar-events-model";
import { cn } from "@/lib/utils";
import { CalendarEventRow } from "./CalendarEventRow";

/** Listelenen en fazla satır; kalanlar "N etkinlik daha" ile Plan'da. */
const LIST_LIMIT = 3;

type TodayCalendarProps = {
  todayKey: string;
  /** Bugünün etkinlikleri (eventsOnDay); boşsa bölüm çizilmez. */
  events: readonly DayEvent[];
  calendars: readonly DisplayCalendar[];
  nowMinutes: number | null;
  onOpenEvent: (item: DayEvent) => void;
  className?: string;
};

/**
 * Bugün › "Takvimde": bugünün Google Takvim etkinlikleri (salt okunur). Biten saatli etkinlik düşer, süren "Şimdi"
 * taşır; tüm gün etkinlikleri başta. İlk üç satır tek kartta, kalanlar "N etkinlik daha" ile Plan'ın bugününe gider.
 * Gösterilecek etkinlik yoksa bölüm hiç çizilmez (yükleniyor iskeleti de yok: takvim görevlerin yanında ikincildir).
 */
export function TodayCalendar({ todayKey, events, calendars, nowMinutes, onOpenEvent, className }: TodayCalendarProps) {
  const view = useMemo(() => todayEventsView(events, nowMinutes), [events, nowMinutes]);
  if (view.items.length === 0) return null;
  const listed = view.items.slice(0, LIST_LIMIT);
  const moreCount = view.items.length - listed.length;
  const planHref = `/dashboard/plan?date=${todayKey}`;

  return (
    <section aria-label="Bugün takvimde" className={cn("lm-rise flex flex-col gap-[10px]", className)} style={{ animationDelay: "270ms" }}>
      <div className="flex min-h-[32px] items-center justify-between gap-[10px] px-[4px]">
        <h2 className="lm-h2">
          Takvimde <span className="ml-[2px] font-medium text-lm-ink3">{view.items.length}</span>
        </h2>
        <Link
          href={planHref}
          className="-mr-[6px] inline-flex min-h-[44px] items-center gap-[2px] rounded-[10px] px-[6px] text-lm-footnote font-medium text-[var(--pri-text)]"
        >
          Plan&apos;da gör
          <SolarIcon name="alt-arrow-right" size={15} />
        </Link>
      </div>
      <ul className="glass-card m-0 list-none overflow-hidden rounded-[20px] p-0">
        {listed.map((item, index) => (
          <li key={item.key} className={cn(index > 0 && "border-t border-[var(--line)]")}>
            <CalendarEventRow
              item={item}
              variant="list"
              calendarName={calendarNameOf(calendars, item.event.calendarId)}
              now={view.ongoing.has(item.key)}
              onOpen={onOpenEvent}
            />
          </li>
        ))}
        {moreCount > 0 ? (
          <li className="border-t border-[var(--line)]">
            <Link
              href={planHref}
              aria-label={`${moreCount} etkinlik daha: Plan'da gör`}
              className="flex min-h-[46px] items-center justify-center gap-[2px] text-lm-footnote font-medium text-lm-ink2 transition-colors duration-200 hover:bg-[var(--tint)]"
            >
              {moreCount} etkinlik daha
              <SolarIcon name="alt-arrow-right" size={14} />
            </Link>
          </li>
        ) : null}
      </ul>
    </section>
  );
}
