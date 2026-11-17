"use client";

import { useState, type RefObject } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { buttonClassName, Sheet } from "@/components/ui/glass";
import { eventTitle, eventWhenLabel, type DisplayEvent } from "@/lib/features/calendar/calendar-events-model";
import { cn } from "@/lib/utils";
import styles from "./calendar.module.css";

function EventFacts({ event, calendarName }: { event: DisplayEvent; calendarName: string | null }) {
  const facts: { label: string; value: string }[] = [];
  if (calendarName) facts.push({ label: "Takvim", value: calendarName });
  if (event.location) facts.push({ label: "Konum", value: event.location });
  if (event.recurring) facts.push({ label: "Tekrar", value: "Tekrarlayan etkinlik" });
  if (event.tentative) facts.push({ label: "Yanıtın", value: "Kesin değil" });
  if (facts.length === 0) return null;
  return (
    <dl className={cn("glass-tint", styles.facts)}>
      {facts.map((fact) => (
        <div key={fact.label} className={styles.fact}>
          <dt className={styles.factLabel}>{fact.label}</dt>
          <dd className={styles.factValue}>{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}

type CalendarEventSheetProps = {
  /** Açık panelin etkinliği; null ise panel kapalı. */
  event: DisplayEvent | null;
  calendarName: string | null;
  onClose: () => void;
  returnFocusFallbackRef?: RefObject<HTMLElement | null>;
};

/**
 * Takvim etkinliğinin kısa ayrıntısı (salt okunur): başlık, zaman, takvim, konum, tekrar ve "Google Takvim'de aç".
 * Not (açıklama) ve katılımcılar gösterilmez (sunucu onları Google'dan hiç istemez); tamamı Google Takvim'dedir.
 * Değişiklik Google Takvim'de ya da Lumi'ye söyleyerek yapılır.
 */
export function CalendarEventSheet({ event, calendarName, onClose, returnFocusFallbackRef }: CalendarEventSheetProps) {
  // Kapanış geçişi sürerken son etkinlik görünür kalır.
  const [shown, setShown] = useState<{ event: DisplayEvent; calendarName: string | null } | null>(null);
  if (event && (shown?.event !== event || shown.calendarName !== calendarName)) setShown({ event, calendarName });
  const current = event ? { event, calendarName } : shown;

  return (
    <Sheet
      open={event !== null}
      onClose={onClose}
      title={current ? eventTitle(current.event) : ""}
      description={current ? eventWhenLabel(current.event) : undefined}
      returnFocusFallbackRef={returnFocusFallbackRef}
    >
      {current ? (
        <>
          <EventFacts event={current.event} calendarName={current.calendarName} />
          {current.event.link ? (
            <a
              href={current.event.link}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(buttonClassName({ variant: "tint", size: "lg", fullWidth: true }), "mt-[16px] gap-[6px]")}
            >
              Google Takvim&apos;de aç
              <SolarIcon name="arrow-right-up" size={18} />
              <span className="sr-only"> (yeni sekmede açılır)</span>
            </a>
          ) : null}
          <p className={styles.sheetCaption}>Bu etkinliği Google Takvim&apos;de ya da Lumi&apos;ye söyleyerek değiştirebilirsin.</p>
        </>
      ) : null}
    </Sheet>
  );
}
