"use client";

import { useCallback, useId, useRef, useState, type RefObject } from "react";
import { BrandLogo } from "@/components/icons/brand";
import { SolarIcon } from "@/components/icons/solar";
import { Button, ErrorNotice, useRetry } from "@/components/ui/glass";
import { cn } from "@/lib/utils";
import { CalendarConnectSheet } from "./CalendarConnectSheet";
import { CalendarDisconnectSheet } from "./CalendarDisconnectSheet";
import { CalendarDisplaySheet } from "./CalendarDisplaySheet";
import { calendarRowView, calendarServiceName, googlePermissionsUrl, type CalendarConnection as CalendarConnectionState } from "./calendar-connection-model";
import { useCalendarReturnNotice, type CalendarConnectionApi } from "./use-calendar-connection";
import styles from "./settings.module.css";

// Ayarlar → AI → Bağlantılar: Google Takvim satırı (logo, ad + durum, eylem düğmesi). Özellik kapalıysa satır hiç
// gösterilmez (backend'i olmayan kontrol yok; bölümde hava durumu satırı kalır). Yüklenirken satır iskeleti, okunamazsa
// kompakt hata notu ("Tekrar dene") görünür (AI tercihleri ile aynı desen). "Bağla" önce kısa bilgilendirme panelini
// açar; "Bağlantıyı kes" onay ister.
// "Yeniden bağlanmalı" durumunda "Yeniden bağla"nın yanında ikincil, sakin "Bağlantıyı kaldır" metin düğmesi kaydı
// tamamen kaldırmak için aynı onay panelini açar. OAuth dönüşündeki ?calendar= sonucu bir kez toast olarak gösterilir.
// Bağlıyken altında "Plan ve Bugün" satırı: etkinliklerin gösterileceği takvimlerin seçimi (CalendarDisplaySheet).

type OpenSheet = "connect" | "disconnect" | "display" | null;

// Google Takvim'in resmi logosu (marka logosu istisnası, DESIGN_SYSTEM.md › İkonlar); her durumda ve iskelette aynı.
function CalendarLogo() {
  return <BrandLogo name="google-calendar" size={18} className={styles.connectionLogo} />;
}

function CalendarRowSkeleton() {
  return (
    <div className={cn(styles.item, styles.connection)} aria-busy="true">
      <CalendarLogo />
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
  connection: CalendarConnectionState;
  actionRef: RefObject<HTMLButtonElement | null>;
  onAction: (sheet: Exclude<OpenSheet, null>) => void;
}) {
  const view = calendarRowView(connection);
  const warn = view.tone === "warn";
  return (
    <div className={cn(styles.item, styles.connection)}>
      <CalendarLogo />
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
 * Bağlıyken Google Takvim satırının altında: Plan ve Bugün'de hangi takvimlerin etkinliklerinin görüneceği. Düğme seçim
 * panelini açar (liste o an Google'dan okunur; satır her açılışta Google'a gitmez).
 */
function CalendarDisplayRow({ actionRef, onOpen }: { actionRef: RefObject<HTMLButtonElement | null>; onOpen: () => void }) {
  return (
    <div className={cn(styles.item, styles.connection)}>
      <SolarIcon name="checklist-minimalistic" size={20} className={cn(styles.rowIcon, styles.connectionIcon)} />
      <div className="min-w-0">
        <span className={styles.connectionLabel}>Plan ve Bugün</span>
        <p className={styles.connectionDetail}>Seçtiğin takvimlerin etkinlikleri görevlerinin yanında görünür.</p>
      </div>
      <div className={styles.connectionAction}>
        <Button ref={actionRef} variant="tint" aria-haspopup="dialog" aria-label="Plan ve Bugün'deki takvimleri seç" onClick={onOpen}>
          Takvimler
        </Button>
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

/** Google Takvim satırları (ve panelleri); "Bağlantılar" bölümünün içinde çizilir (ConnectionsSection). */
export function CalendarConnection({ calendar }: { calendar: CalendarConnectionApi }) {
  const { status, connection, revokeFailed, reload, connect, disconnect } = calendar;
  const { retrying, retry } = useRetry(reload);
  const [sheet, setSheet] = useState<OpenSheet>(null);
  const actionRef = useRef<HTMLButtonElement>(null);
  const displayRef = useRef<HTMLButtonElement>(null);
  const closeSheet = useCallback(() => setSheet(null), []);
  const openConnect = useCallback(() => setSheet("connect"), []);

  useCalendarReturnNotice(openConnect);

  const hidden = status === "ready" && !connection?.enabled;
  const showError = status === "error" || (retrying && status === "loading");

  return (
    <>
      {hidden ? null : (
        <>
          {showError ? (
            <ErrorNotice
              compact
              surface="none"
              title="Takvim bağlantısı yüklenemedi."
              onRetry={retry}
              retrying={retrying}
              className={cn(styles.item, styles.connectionError, styles.inlineError)}
            />
          ) : status === "ready" && connection ? (
            <>
              <CalendarRow connection={connection} actionRef={actionRef} onAction={setSheet} />
              {connection.status === "active" ? (
                <CalendarDisplayRow actionRef={displayRef} onOpen={() => setSheet("display")} />
              ) : null}
            </>
          ) : (
            <CalendarRowSkeleton />
          )}
          {revokeFailed && !showError ? <RevokeNote /> : null}
        </>
      )}

      {/* Paneller satırdan bağımsız bağlıdır: satır gizlense de (ör. özellik kapandı) açık panel kapanış geçişini oynar. */}
      <CalendarConnectSheet open={sheet === "connect"} onClose={closeSheet} connect={connect} returnFocusFallbackRef={actionRef} />
      <CalendarDisconnectSheet
        open={sheet === "disconnect"}
        onClose={closeSheet}
        disconnect={disconnect}
        returnFocusFallbackRef={actionRef}
      />
      <CalendarDisplaySheet open={sheet === "display"} onClose={closeSheet} returnFocusFallbackRef={displayRef} />
    </>
  );
}
