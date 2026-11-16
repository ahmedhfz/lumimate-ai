"use client";

import { useRef, useState } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { Button } from "@/components/ui/glass";
import { cn } from "@/lib/utils";
import { CalendarFeedSheet } from "./CalendarFeedSheet";
import { calendarFeedSummary } from "./calendar-feed-model";
import type { CalendarFeedApi } from "./use-calendar-feed";
import styles from "./settings.module.css";

// Ayarlar → AI → Bağlantılar → "Takvim adresi" satırı (Google Takvim satırıyla aynı düzen: ikon, ad + durum, eylem
// düğmesi). Düğme takvim adresi panelini açar. Yüklenirken durum yerine iskelet, okunamazsa kısa not. Google Takvim
// bağlantısından (asistanın OAuth ile okuyup yazması) ayrıdır ve her ortamda görünür.

export function CalendarFeedRow({ api }: { api: CalendarFeedApi }) {
  const [open, setOpen] = useState(false);
  const actionRef = useRef<HTMLButtonElement>(null);
  const { status, feed } = api;

  return (
    <>
      <div className={cn(styles.item, styles.connection)}>
        <SolarIcon name="calendar" size={20} className={cn(styles.rowIcon, styles.connectionIcon)} />
        <div className="min-w-0">
          <span className={styles.connectionLabel}>Takvim adresi</span>
          {status === "loading" ? (
            <>
              <span className="sr-only">Durum yükleniyor</span>
              <span aria-hidden="true" className="mt-[8px] block h-[10px] w-[180px] max-w-full rounded-full bg-[var(--track)]" />
            </>
          ) : (
            <p className={styles.connectionDetail}>{status === "error" ? "Adresin durumu okunamadı" : calendarFeedSummary(feed)}</p>
          )}
        </div>
        <div className={styles.connectionAction}>
          <Button
            ref={actionRef}
            variant="tint"
            aria-haspopup="dialog"
            aria-label={feed ? "Takvim adresini yönet" : "Takvim adresini kur"}
            onClick={() => setOpen(true)}
          >
            {feed ? "Yönet" : "Kur"}
          </Button>
        </div>
      </div>
      <CalendarFeedSheet open={open} onClose={() => setOpen(false)} api={api} returnFocusFallbackRef={actionRef} />
    </>
  );
}
