"use client";

import { SolarIcon } from "@/components/icons/solar";
import { Button } from "@/components/ui/glass";
import { cn } from "@/lib/utils";
import { calendarAccountView, type CalendarAccount, type CalendarAccountAction } from "./calendar-connection-model";
import { EmailText } from "./EmailText";
import styles from "./settings.module.css";

// Ayarlar → AI → Bağlantılar → Google Takvim: bağlı bir Google hesabının satırı (hesap listesinin öğesi). Satır "Google
// Takvim" başlığının metin sütununda durur: üstte e-posta, altında durum (birden çok hesapta "Varsayılan hesap";
// yeniden bağlanmalıysa uyarı tonunda neden), etkin hesapta Google Görevler izni yoksa küçük, sakin not ve "İzin ver".
// Eylemler ≥640'ta sağda, <640'ta metnin altında (bağlantı satırı kuralı). Birincil düğme her durumda aynı yerde kalır
// (yalnız etiketi değişir): "Varsayılan yap" başarılı olunca odak kaybolmaz.

export type CalendarAccountRowAction = CalendarAccountAction | "tasks";

export function CalendarAccountRow({
  account,
  accountCount,
  defaultPending,
  onAction,
}: {
  account: CalendarAccount;
  accountCount: number;
  /** Bu hesap için "Varsayılan yap" isteği sürüyor (düğme meşgul; ikinci dokunuş istek atmaz). */
  defaultPending: boolean;
  onAction: (action: CalendarAccountRowAction, account: CalendarAccount) => void;
}) {
  const view = calendarAccountView(account, accountCount);
  const { primary, secondary } = view;
  return (
    <li className="grid grid-cols-[minmax(0,1fr)] gap-y-[10px] border-t border-[var(--line)] py-[12px] sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-x-[12px]">
      <div className="min-w-0">
        <span className={cn(styles.connectionLabel, "[overflow-wrap:anywhere]")}>
          <EmailText text={account.email} />
        </span>
        {view.defaultNote ? <p className={cn(styles.connectionDetail, "font-medium")}>{view.defaultNote}</p> : null}
        {view.warn ? (
          <p className={styles.connectionDetail} data-tone="warn">
            <SolarIcon name="danger-triangle" size={16} className="mt-[1px] flex-none" />
            <span className="min-w-0">
              <span className="sr-only">{`${view.warn.srStatus}: `}</span>
              {view.warn.text}
            </span>
          </p>
        ) : null}
        {view.tasks ? (
          // Görevler izni: sakin, nötr not. "İzin ver" küçük metin düğmesidir; görsel küçük kalır, vuruş alanı ::after ile
          // 44 px'e büyür (dikeyde 13 px). Notun altındaki 4 px + satır aralığı (10 px) bu taşmaya yeter: <640'ta alttaki
          // eylem düğmeleriyle vuruş alanları üst üste binmez.
          <p className="m-0 mb-[4px] mt-[2px] text-[13px] leading-[18px] text-[var(--ink2)] [overflow-wrap:anywhere]">
            {view.tasks.text}{" "}
            <button
              type="button"
              aria-haspopup="dialog"
              aria-label={view.tasks.name}
              className="relative whitespace-nowrap rounded-[4px] border-0 bg-transparent p-0 font-medium text-[var(--pri-text)] underline decoration-[color-mix(in_srgb,var(--pri-text)_45%,transparent)] underline-offset-2 after:absolute after:inset-x-[-6px] after:inset-y-[-13px] after:content-[''] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--pri)]"
              onClick={() => onAction("tasks", account)}
            >
              {view.tasks.label}
            </button>
          </p>
        ) : null}
      </div>
      <div className={cn(styles.connectionActions, "sm:justify-end")}>
        <Button
          variant="tint"
          aria-haspopup={primary.action === "default" ? undefined : "dialog"}
          aria-label={primary.name}
          loading={primary.action === "default" && defaultPending}
          className={cn(primary.danger && "text-[var(--rose-text)]")}
          onClick={() => onAction(primary.action, account)}
        >
          {primary.label}
        </Button>
        {/* İkincil, sakin eylem: kaldırma onay panelini açar. */}
        {secondary ? (
          <Button
            variant="ghost"
            aria-haspopup="dialog"
            aria-label={secondary.name}
            className="px-[10px] text-[var(--ink2)]"
            onClick={() => onAction(secondary.action, account)}
          >
            {secondary.label}
          </Button>
        ) : null}
      </div>
    </li>
  );
}
