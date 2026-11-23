"use client";

import Link from "next/link";
import { SolarIcon } from "@/components/icons/solar";
import { EmailText } from "@/components/settings/EmailText";
import {
  dayEventA11yLabel,
  dayEventRangeLabel,
  eventTitle,
  reauthNoteText,
  type DayEvent,
} from "@/lib/features/calendar/calendar-events-model";
import { settingsHref } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import styles from "./calendar.module.css";

type CalendarEventRowProps = {
  item: DayEvent;
  calendarName: string | null;
  /**
   * "agenda": Plan ajandası (geniş kartta saat sütunlu, dar kartta saat yalnız alt satırda; iki düzende de başlık görev
   * satırlarıyla hizalı); "list": Bugün (saat ikinci satırda).
   */
  variant?: "agenda" | "list";
  /** Etkinlik şu an sürüyor (Bugün). */
  now?: boolean;
  onOpen: (item: DayEvent) => void;
};

/**
 * Salt okunur takvim etkinliği satırı: solda (görevin tamamlama dairesinin yerinde) dekoratif takvim karosu, sağda
 * ayrıntı panelini açan düğme. Başlık ve altında saat aralığı · takvim adı. Görev değildir: tamamlanamaz, renk taşımaz.
 */
export function CalendarEventRow({ item, calendarName, variant = "agenda", now = false, onOpen }: CalendarEventRowProps) {
  const range = dayEventRangeLabel(item);
  const meta = calendarName ? `${range} · ${calendarName}` : range;
  const time = item.allDay ? "" : (item.startTime ?? "");
  return (
    <div className={cn(styles.rowLine, item.event.tentative && styles.isTentative)}>
      <span aria-hidden="true" className={styles.glyphCell}>
        <span className={styles.glyph}>
          <SolarIcon name="calendar" size={16} />
        </span>
      </span>
      <button
        type="button"
        className={styles.row}
        aria-haspopup="dialog"
        aria-label={`${dayEventA11yLabel(item, calendarName)}${now ? ", şu an sürüyor" : ""}`}
        onClick={() => onOpen(item)}
      >
        {variant === "agenda" ? <span className={styles.time}>{time}</span> : null}
        <span className={styles.body}>
          <span className={styles.title}>{eventTitle(item.event)}</span>
          <span className={styles.meta}>
            {item.event.recurring ? <SolarIcon name="repeat" size={13} className="flex-none" /> : null}
            {/* İkinci hesabın birincil takviminin adı e-postadır: rastgele harften bölünüp iki satırda kesilmesin. */}
            <span className={styles.metaText}>
              <EmailText text={meta} />
            </span>
          </span>
        </span>
        {now ? <span className={styles.now}>Şimdi</span> : null}
        <SolarIcon name="alt-arrow-right" size={16} className={styles.chevron} />
      </button>
    </div>
  );
}

/**
 * Bağlantı yenilenmeli: etkinliklerin altında tek satırlık sakin not ve Ayarlar bağlantısı (her açılışta dürtmez).
 * Hangi hesabın (e-postasıyla) yenilenmesi gerektiğini söyler; diğer hesapların etkinlikleri görünmeye devam eder.
 * Hesap bilinmiyorsa genel cümle.
 */
export function CalendarReauthNote({ emails = [], className }: { emails?: readonly string[]; className?: string }) {
  return (
    <p className={cn(styles.note, className)}>
      <SolarIcon name="info-circle" size={16} className="mt-[1px] flex-none" />
      <span className={styles.noteText}>
        <EmailText text={reauthNoteText(emails)} />{" "}
        <Link href={`${settingsHref}?tab=ai`} className={styles.noteLink}>
          Ayarlar
        </Link>
      </span>
    </p>
  );
}
