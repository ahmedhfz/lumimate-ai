"use client";

import { useCallback, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { Button, ErrorNotice, useRetry } from "@/components/ui/glass";
import { cn } from "@/lib/utils";
import { CalendarConnectSheet } from "./CalendarConnectSheet";
import { CalendarDisconnectSheet } from "./CalendarDisconnectSheet";
import { calendarRowView, calendarServiceName, googlePermissionsUrl, type CalendarConnection } from "./calendar-connection-model";
import { SettingsSection } from "./settings-ui";
import { useCalendarReturnNotice, type CalendarConnectionApi } from "./use-calendar-connection";
import styles from "./settings.module.css";

// Ayarlar → AI → Bağlantılar: Google Takvim satırı (ikon, ad + durum, eylem düğmesi) ve altında bölümün diğer satırları
// (children: ana ekran kısayolları). Takvim özelliği kapalıysa takvim satırı hiç gösterilmez (backend'i olmayan kontrol
// yok); başka satır da yoksa bölüm gizlenir. Yüklenirken satır iskeleti, okunamazsa kompakt hata notu ("Tekrar dene")
// görünür (AI tercihleri ile aynı desen). "Bağla" önce kısa bilgilendirme panelini açar; "Bağlantıyı kes" onay ister.
// "Yeniden bağlanmalı" durumunda "Yeniden bağla"nın yanında ikincil, sakin "Bağlantıyı kaldır" metin düğmesi kaydı
// tamamen kaldırmak için aynı onay panelini açar. OAuth dönüşündeki ?calendar= sonucu bir kez toast olarak gösterilir.

type OpenSheet = "connect" | "disconnect" | null;

function CalendarIcon() {
  return <SolarIcon name="calendar" size={20} className={cn(styles.rowIcon, styles.connectionIcon)} />;
}

function CalendarRowSkeleton() {
  return (
    <div className={cn(styles.item, styles.connection)} aria-busy="true">
      <CalendarIcon />
      <div className="min-w-0">
        <span className={styles.connectionLabel}>{calendarServiceName}</span>
        <span className="sr-only">Bağlantı durumu yükleniyor</span>
        <span aria-hidden="true" className="mt-[8px] block h-[10px] w-[160px] max-w-full rounded-full bg-[var(--track)]" />
      </div>
      {/* Düğmenin yeri: yüklenince satır yüksekliği değişmesin. */}
      <span aria-hidden="true" className={cn(styles.connectionAction, "h-[44px] w-[96px] rounded-[14px] bg-[var(--tint)]")} />
    </div>
  );
}

function CalendarRow({
  connection,
  actionRef,
  onAction,
}: {
  connection: CalendarConnection;
  actionRef: RefObject<HTMLButtonElement | null>;
  onAction: (sheet: Exclude<OpenSheet, null>) => void;
}) {
  const view = calendarRowView(connection);
  const warn = view.tone === "warn";
  return (
    <div className={cn(styles.item, styles.connection)}>
      <CalendarIcon />
      <div className="min-w-0">
        <span className={styles.connectionLabel}>{calendarServiceName}</span>
        <p className={styles.connectionDetail} data-tone={warn ? "warn" : undefined}>
          {warn ? <SolarIcon name="danger-triangle" size={16} className="mt-[1px] flex-none" /> : null}
          <span className="min-w-0">
            {view.srStatus ? <span className="sr-only">{`${view.srStatus}: `}</span> : null}
            {view.detail}
          </span>
        </p>
      </div>
      <div className={cn(styles.connectionAction, styles.connectionActions)}>
        {/* Aynı düğme her durumda yerinde kalır (yalnız etiketi değişir): panel kapanınca odak buraya döner. */}
        <Button
          ref={actionRef}
          variant="tint"
          aria-haspopup="dialog"
          aria-label={view.actionName}
          className={cn(view.action === "disconnect" && "text-[var(--rose-text)]")}
          onClick={() => onAction(view.action === "disconnect" ? "disconnect" : "connect")}
        >
          {view.actionLabel}
        </Button>
        {/* İkincil, sakin eylem (yalnız "yeniden bağlanmalı"): kaydı tamamen kaldırır; kesme onayı panelini açar. */}
        {view.secondary ? (
          <Button
            variant="ghost"
            aria-haspopup="dialog"
            aria-label={view.secondary.name}
            className="px-[10px] text-[var(--ink2)]"
            onClick={() => onAction(view.secondary?.action ?? "disconnect")}
          >
            {view.secondary.label}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Bağlantı kesildi ama Google'daki izin kaldırılamadı: kullanıcı erişimi Google hesabından ayrıca kaldırmalı. Kalıcıdır
 * (sayfadan ayrılana kadar). Canlı bölge değildir: aynı anda çıkan toast durumu duyurur (çift okuma olmasın).
 */
function RevokeNote() {
  const textId = useId();
  return (
    <div className={cn(styles.item, styles.connectionNote)}>
      <SolarIcon name="danger-triangle" size={18} className="justify-self-center text-[var(--warn-text)]" />
      <div className="min-w-0">
        <p id={textId} className="m-0 text-lm-footnote font-medium text-[var(--ink)]">
          {"Google'daki izin kaldırılamadı. LumiMate erişimini Google hesabındaki izinler sayfasından ayrıca kaldır."}
        </p>
        <a
          href={googlePermissionsUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-describedby={textId}
          className="lm-link -ml-[6px] gap-[4px]"
        >
          İzinler sayfasını aç
          <SolarIcon name="arrow-right-up" size={16} />
          <span className="sr-only"> (yeni sekmede açılır)</span>
        </a>
      </div>
    </div>
  );
}

export function CalendarConnectionSection({
  calendar,
  delay = 0,
  children,
}: {
  calendar: CalendarConnectionApi;
  delay?: number;
  /** Bölümün diğer bağlantı satırları (ör. ana ekran kısayolları); takvim kapalıyken bölüm yalnız bunlarla görünür. */
  children?: ReactNode;
}) {
  const { status, connection, revokeFailed, reload, connect, disconnect } = calendar;
  const { retrying, retry } = useRetry(reload);
  const [sheet, setSheet] = useState<OpenSheet>(null);
  const actionRef = useRef<HTMLButtonElement>(null);
  const closeSheet = useCallback(() => setSheet(null), []);
  const openConnect = useCallback(() => setSheet("connect"), []);

  useCalendarReturnNotice(openConnect);

  const calendarHidden = status === "ready" && !connection?.enabled;
  const showError = status === "error" || (retrying && status === "loading");

  return (
    <>
      {calendarHidden && !children ? null : (
        <SettingsSection id="settings-ai-connections" title="Bağlantılar" delay={delay}>
          {calendarHidden ? null : showError ? (
            <ErrorNotice
              compact
              surface="none"
              title="Takvim bağlantısı yüklenemedi."
              onRetry={retry}
              retrying={retrying}
              className={cn(styles.item, styles.connectionError)}
            />
          ) : status === "ready" && connection ? (
            <CalendarRow connection={connection} actionRef={actionRef} onAction={setSheet} />
          ) : (
            <CalendarRowSkeleton />
          )}
          {revokeFailed && !showError && !calendarHidden ? <RevokeNote /> : null}
          {children}
        </SettingsSection>
      )}

      {/* Paneller bölümden bağımsız bağlıdır: bölüm gizlense de (ör. özellik kapandı) açık panel kapanış geçişini oynar. */}
      <CalendarConnectSheet open={sheet === "connect"} onClose={closeSheet} connect={connect} returnFocusFallbackRef={actionRef} />
      <CalendarDisconnectSheet
        open={sheet === "disconnect"}
        onClose={closeSheet}
        disconnect={disconnect}
        returnFocusFallbackRef={actionRef}
      />
    </>
  );
}
