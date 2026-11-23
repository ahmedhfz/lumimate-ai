"use client";

import { useState, type RefObject } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { EmailText } from "@/components/settings/EmailText";
import { buttonClassName, Sheet } from "@/components/ui/glass";
import {
  eventLinkFor,
  eventTitle,
  eventWhenLabel,
  sheetAccountLabel,
  type DisplayEvent,
} from "@/lib/features/calendar/calendar-events-model";
import { cn } from "@/lib/utils";
import styles from "./calendar.module.css";

type Fact = { label: string; value: string; sub?: string };

function EventFacts({ event, calendarName, accountLabel }: { event: DisplayEvent; calendarName: string | null; accountLabel: string | null }) {
  const facts: Fact[] = [];
  // Birden çok hesapta takvim adının altında hesabın e-postası (iki hesapta aynı adlı takvim ayırt edilsin).
  if (calendarName) facts.push({ label: "Takvim", value: calendarName, sub: accountLabel ?? undefined });
  else if (accountLabel) facts.push({ label: "Takvim", value: accountLabel });
  if (event.location) facts.push({ label: "Konum", value: event.location });
  if (event.recurring) facts.push({ label: "Tekrar", value: "Tekrarlayan etkinlik" });
  if (event.tentative) facts.push({ label: "Yanıtın", value: "Kesin değil" });
  if (facts.length === 0) return null;
  return (
    <dl className={cn("glass-tint", styles.facts)}>
      {facts.map((fact) => (
        <div key={fact.label} className={styles.fact}>
          <dt className={styles.factLabel}>{fact.label}</dt>
          <dd className={styles.factValue}>
            {/* Takvim adı (birincil takvimde hesabın e-postası) ve altındaki hesap e-postası okunur yerden kırılır. */}
            <EmailText text={fact.value} />
            {fact.sub ? (
              <span className={styles.factSub}>
                <EmailText text={fact.sub} />
              </span>
            ) : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}

type CalendarEventSheetProps = {
  /** Açık panelin etkinliği; null ise panel kapalı. */
  event: DisplayEvent | null;
  calendarName: string | null;
  /** Etkinliğin okunduğu hesabın e-postası (bağlantı o hesapta açılır); bilinmiyorsa null. */
  accountEmail?: string | null;
  /** Birden çok Google hesabı bağlı: e-posta takvim adının yanında gösterilir. Tek hesapta panel bugünkü gibidir. */
  multipleAccounts?: boolean;
  onClose: () => void;
  returnFocusFallbackRef?: RefObject<HTMLElement | null>;
};

type Shown = { event: DisplayEvent; calendarName: string | null; accountEmail: string | null; multipleAccounts: boolean };

/**
 * Takvim etkinliğinin kısa ayrıntısı (salt okunur): başlık, zaman, takvim (birden çok hesapta altında hesabın
 * e-postası), konum, tekrar ve "Google Takvim'de aç" (etkinliğin hesabında açılır: `authuser`). Not (açıklama) ve
 * katılımcılar gösterilmez (sunucu onları Google'dan hiç istemez); tamamı Google Takvim'dedir. Değişiklik Google
 * Takvim'de ya da Lumi'ye söyleyerek yapılır.
 */
export function CalendarEventSheet({
  event,
  calendarName,
  accountEmail = null,
  multipleAccounts = false,
  onClose,
  returnFocusFallbackRef,
}: CalendarEventSheetProps) {
  // Kapanış geçişi sürerken son etkinlik görünür kalır.
  const [shown, setShown] = useState<Shown | null>(null);
  if (
    event &&
    (shown?.event !== event ||
      shown.calendarName !== calendarName ||
      shown.accountEmail !== accountEmail ||
      shown.multipleAccounts !== multipleAccounts)
  ) {
    setShown({ event, calendarName, accountEmail, multipleAccounts });
  }
  const current: Shown | null = event ? { event, calendarName, accountEmail, multipleAccounts } : shown;
  const link = current ? eventLinkFor(current.event.link, current.accountEmail) : undefined;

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
          <EventFacts
            event={current.event}
            calendarName={current.calendarName}
            accountLabel={sheetAccountLabel(current.calendarName, current.accountEmail, current.multipleAccounts)}
          />
          {link ? (
            <a
              href={link}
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
