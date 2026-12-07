"use client";

import { useCallback, useId, useRef, useState, type RefObject } from "react";
import { BrandLogo } from "@/components/icons/brand";
import { SolarIcon } from "@/components/icons/solar";
import { Button, ErrorNotice, useRetry, useToast } from "@/components/ui/glass";
import { cn } from "@/lib/utils";
import { CalendarAccountRow, type CalendarAccountRowAction } from "./CalendarAccountRow";
import { CalendarConnectSheet } from "./CalendarConnectSheet";
import { CalendarDisconnectSheet, type CalendarRemoveTarget } from "./CalendarDisconnectSheet";
import { CalendarDisplaySheet } from "./CalendarDisplaySheet";
import { EmailText } from "./EmailText";
import {
  addAccountTarget,
  calendarAddView,
  calendarHeadView,
  calendarServiceName,
  defaultChangedToast,
  googlePermissionsUrl,
  hasActiveAccount,
  revokeNoteText,
  type CalendarAccount,
  type CalendarConnectTarget,
  type CalendarConnection as CalendarConnectionState,
} from "./calendar-connection-model";
import { useCalendarReturnNotice, type CalendarConnectionApi } from "./use-calendar-connection";
import styles from "./settings.module.css";

// Ayarlar → AI → Bağlantılar: Google Takvim (birden çok Google hesabı, en çok 3). Özellik kapalıysa hiç gösterilmez
// (backend'i olmayan kontrol yok). Yüklenirken satır iskeleti, okunamazsa kompakt hata notu ("Tekrar dene").
// Düzen: "Google Takvim" baş satırı (logo, ad, kısa açıklama). Hesap yokken sağında "Bağla" (bugünkü bağlanma deneyimi:
// önce kısa bilgilendirme paneli). Hesap varken altında, metin sütununda hesap listesi (CalendarAccountRow: e-posta,
// durum, Kaldır / Yeniden bağla / Varsayılan yap, Google Görevler izni notu) ve en altta "Hesap ekle" ya da sınır dolunca
// kısa not. Kaldırma onay ister; Google'daki izni kaldırılamayan hesap için kalıcı not. OAuth dönüşündeki ?calendar=
// sonucu bir kez toast olarak gösterilir. Etkin hesap varken altında "Plan ve Bugün" satırı: takvim seçimi paneli.
// Bağlantı kaldıran ya da varsayılanı değiştiren hiçbir düğme çift dokunuşla iki kez yazmaz.

type OpenSheet = "connect" | "remove" | "display" | null;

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

/**
 * Google'daki izni kaldırılamayan hesap: kullanıcı erişimi o Google hesabından ayrıca kaldırmalı. Kalıcıdır (sayfadan
 * ayrılana kadar). Canlı bölge değildir: aynı anda çıkan toast durumu duyurur (çift okuma olmasın).
 */
function RevokeNote({ email }: { email: string }) {
  const textId = useId();
  return (
    <div className="flex items-start gap-[8px] border-t border-[var(--line)] pt-[12px]">
      <SolarIcon name="danger-triangle" size={16} className="mt-[1px] flex-none text-[var(--warn-text)]" />
      <div className="min-w-0">
        <p id={textId} className="m-0 text-lm-footnote font-medium text-[var(--ink)] [overflow-wrap:anywhere]">
          <EmailText text={revokeNoteText(email)} />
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

function CalendarBlock({
  connection,
  revokeFailedEmails,
  addRef,
  defaultPendingId,
  onConnect,
  onAccountAction,
}: {
  connection: CalendarConnectionState;
  revokeFailedEmails: string[];
  /** "Bağla" (hesap yokken) ya da "Hesap ekle": hesabı kaldırınca odağın döneceği yer. */
  addRef: RefObject<HTMLButtonElement | null>;
  defaultPendingId: string | null;
  onConnect: (target: CalendarConnectTarget) => void;
  onAccountAction: (action: CalendarAccountRowAction, account: CalendarAccount) => void;
}) {
  const head = calendarHeadView(connection);
  const add = calendarAddView(connection);
  const { accounts } = connection;
  return (
    <div className={cn(styles.item, styles.connection)}>
      <CalendarLogo />
      <div className="min-w-0">
        <span className={styles.connectionLabel}>{calendarServiceName}</span>
        <p className={styles.connectionDetail}>
          <span className="min-w-0">
            {head.srStatus ? <span className="sr-only">{`${head.srStatus}: `}</span> : null}
            {head.detail}
          </span>
        </p>
      </div>
      {head.connect ? (
        <div className={styles.connectionAction}>
          <Button ref={addRef} variant="tint" aria-haspopup="dialog" aria-label={head.connect.name} onClick={() => onConnect(addAccountTarget)}>
            {head.connect.label}
          </Button>
        </div>
      ) : null}
      {accounts.length > 0 || revokeFailedEmails.length > 0 ? (
        // Hesaplar başlığın metin sütununda (≥640'ta düğme sütununa da uzanır); aralarında ince çizgi. Liste yalnız
        // hesaplardır; izin notları ve "Hesap ekle" listenin altında ayrı bloklardır (ekran okuyucu öğe sayısı doğru).
        <div className="min-w-0 [grid-column:2/-1]">
          {accounts.length > 0 ? (
            <ul aria-label="Bağlı Google hesapları" className="m-0 list-none p-0">
              {accounts.map((account) => (
                <CalendarAccountRow
                  key={account.id}
                  account={account}
                  accountCount={accounts.length}
                  defaultPending={defaultPendingId === account.id}
                  onAction={onAccountAction}
                />
              ))}
            </ul>
          ) : null}
          {revokeFailedEmails.map((email) => (
            <RevokeNote key={email} email={email} />
          ))}
          {add?.kind === "add" ? (
            // Düğmenin yazısı 44 px'lik vuruş alanında ortalı: alttaki boşluk satırın dolgusuyla eşit görünsün diye blok
            // kartın alt dolgusuna biraz yaslanır (vuruş alanı satırın içinde kalır).
            <div className="-mb-[8px] border-t border-[var(--line)] pt-[4px]">
              <Button
                ref={addRef}
                variant="ghost"
                aria-haspopup="dialog"
                aria-label={add.name}
                className="-ml-[6px] gap-[6px]"
                onClick={() => onConnect(addAccountTarget)}
              >
                <SolarIcon name="add-circle" size={20} />
                {add.label}
              </Button>
            </div>
          ) : add?.kind === "full" ? (
            <p className="lm-cap border-t border-[var(--line)] pt-[12px]">{add.note}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Bağlıyken Google Takvim bloğunun altında: Plan ve Bugün'de hangi takvimlerin etkinliklerinin görüneceği. Düğme seçim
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

/** Google Takvim satırları (ve panelleri); "Bağlantılar" bölümünün içinde çizilir (ConnectionsSection). */
export function CalendarConnection({ calendar }: { calendar: CalendarConnectionApi }) {
  const { status, connection, revokeFailedEmails, reload, connect, disconnect, setDefault } = calendar;
  const { retrying, retry } = useRetry(reload);
  const { showToast } = useToast();
  const [sheet, setSheet] = useState<OpenSheet>(null);
  // Panel hedefleri kapanışta sıfırlanmaz: kapanış geçişi boyunca panel aynı hesabı söylemeye devam eder.
  const [connectTarget, setConnectTarget] = useState<CalendarConnectTarget>(addAccountTarget);
  const [removeTarget, setRemoveTarget] = useState<CalendarRemoveTarget | null>(null);
  const [defaultPendingId, setDefaultPendingId] = useState<string | null>(null);
  const defaultPendingRef = useRef(false);
  const addRef = useRef<HTMLButtonElement>(null);
  const displayRef = useRef<HTMLButtonElement>(null);
  const closeSheet = useCallback(() => setSheet(null), []);
  const openConnect = useCallback((target: CalendarConnectTarget) => {
    setConnectTarget(target);
    setSheet("connect");
  }, []);

  useCalendarReturnNotice({ status, connection, onRetry: openConnect });

  const changeDefault = async (account: CalendarAccount) => {
    if (defaultPendingRef.current) return;
    defaultPendingRef.current = true;
    setDefaultPendingId(account.id);
    const result = await setDefault(account.id);
    defaultPendingRef.current = false;
    setDefaultPendingId(null);
    if (result.ok) {
      const toast = defaultChangedToast(result.email);
      showToast({ text: toast.text, kind: toast.kind });
    } else {
      showToast({ text: result.error, kind: "error", onRetry: result.retryable ? () => void changeDefault(account) : undefined });
    }
  };

  const handleAccountAction = (action: CalendarAccountRowAction, account: CalendarAccount) => {
    if (action === "default") {
      void changeDefault(account);
    } else if (action === "remove") {
      setRemoveTarget({ account, accounts: connection?.accounts ?? [account] });
      setSheet("remove");
    } else {
      openConnect({ mode: action, accountId: account.id, email: account.email });
    }
  };

  const hidden = status === "ready" && !connection?.enabled;
  const showError = status === "error" || (retrying && status === "loading");

  return (
    <>
      {hidden ? null : showError ? (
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
          <CalendarBlock
            connection={connection}
            revokeFailedEmails={revokeFailedEmails}
            addRef={addRef}
            defaultPendingId={defaultPendingId}
            onConnect={openConnect}
            onAccountAction={handleAccountAction}
          />
          {hasActiveAccount(connection) ? <CalendarDisplayRow actionRef={displayRef} onOpen={() => setSheet("display")} /> : null}
        </>
      ) : (
        <CalendarRowSkeleton />
      )}

      {/* Paneller satırdan bağımsız bağlıdır: satır gizlense de (ör. özellik kapandı) açık panel kapanış geçişini oynar. */}
      <CalendarConnectSheet
        open={sheet === "connect"}
        onClose={closeSheet}
        target={connectTarget}
        accountCount={connection?.accounts.length ?? 0}
        connect={connect}
        returnFocusFallbackRef={addRef}
      />
      <CalendarDisconnectSheet
        open={sheet === "remove"}
        onClose={closeSheet}
        target={removeTarget}
        disconnect={disconnect}
        returnFocusFallbackRef={addRef}
      />
      <CalendarDisplaySheet open={sheet === "display"} onClose={closeSheet} returnFocusFallbackRef={displayRef} />
    </>
  );
}
