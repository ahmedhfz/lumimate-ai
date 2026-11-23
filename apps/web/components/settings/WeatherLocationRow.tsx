"use client";

import { useCallback, useRef, useState } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { Button, ErrorNotice, useRetry, useToast } from "@/components/ui/glass";
import { cn } from "@/lib/utils";
import type { WeatherLocationApi } from "./use-weather-location";
import { weatherRowView, weatherServiceName } from "./weather-location-model";
import { WeatherLocationSheet, WeatherSources } from "./WeatherLocationSheet";
import styles from "./settings.module.css";

// Ayarlar → AI → Bağlantılar: hava durumu satırı (Google Takvim satırıyla aynı kalıp: ikon, ad + durum, eylem). Şehir
// yoksa "Şehir seç", varsa şehir ve "Değiştir" + ikincil sakin "Kaldır" (toast'ta "Geri al"). Altında veri kaynağı ve
// lisans bağlantısı (Open-Meteo, CC BY 4.0). Yüklenirken iskelet, okunamazsa kompakt hata notu ("Tekrar dene").

function WeatherIcon() {
  return <SolarIcon name="sun-2" size={20} className={cn(styles.rowIcon, styles.connectionIcon)} />;
}

function WeatherRowSkeleton() {
  return (
    <div className={cn(styles.item, styles.connection)} aria-busy="true">
      <WeatherIcon />
      <div className="min-w-0">
        <span className={styles.connectionLabel}>{weatherServiceName}</span>
        <span className="sr-only">Şehir yükleniyor</span>
        <span aria-hidden="true" className="mt-[8px] block h-[10px] w-[140px] max-w-full rounded-full bg-[var(--track)]" />
      </div>
      <span aria-hidden="true" className={cn(styles.connectionAction, "h-[44px] w-[96px] rounded-[14px] bg-[var(--tint)]")} />
    </div>
  );
}

export function WeatherLocationRow({ weather }: { weather: WeatherLocationApi }) {
  const { status, location, reload, save, remove } = weather;
  const { retrying, retry } = useRetry(reload);
  const { showToast } = useToast();
  const [open, setOpen] = useState(false);
  const [removing, setRemoving] = useState(false);
  const actionRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);

  const showError = status === "error" || (retrying && status === "loading");

  const handleRemove = async () => {
    if (removing || !location) return;
    const previous = location;
    setRemoving(true);
    const result = await remove();
    setRemoving(false);
    // Satır yeniden çizilince "Kaldır" düğmesi kalkar: odak birincil düğmeye ("Şehir seç") geçer.
    actionRef.current?.focus();
    if (!result.ok) {
      showToast({ text: result.error, kind: "error", onRetry: () => void handleRemove() });
      return;
    }
    showToast({
      text: "Hava durumu şehri kaldırıldı",
      kind: "delete",
      onUndo: () => {
        void save(previous.id).then((restored) => {
          if (!restored.ok) showToast({ text: restored.error, kind: "error" });
        });
      },
    });
  };

  const view = status === "ready" ? weatherRowView(location) : null;

  return (
    <>
      {showError ? (
        <ErrorNotice
          compact
          surface="none"
          title="Hava durumu şehri yüklenemedi."
          onRetry={retry}
          retrying={retrying}
          className={cn(styles.item, styles.connectionError, styles.inlineError)}
        />
      ) : view ? (
        <div className={cn(styles.item, styles.connection)}>
          <WeatherIcon />
          <div className="min-w-0">
            <span className={styles.connectionLabel}>{weatherServiceName}</span>
            <p className={styles.connectionDetail}>
              <span className="min-w-0">
                {view.srStatus ? <span className="sr-only">{`${view.srStatus}: `}</span> : null}
                {view.detail}
              </span>
            </p>
            <WeatherSources />
          </div>
          <div className={cn(styles.connectionAction, styles.connectionActions)}>
            <Button
              ref={actionRef}
              variant="tint"
              aria-haspopup="dialog"
              aria-label={view.actionName}
              onClick={() => setOpen(true)}
            >
              {view.actionLabel}
            </Button>
            {view.removable ? (
              <Button
                variant="ghost"
                className="px-[10px] text-[var(--ink2)]"
                aria-label="Hava durumu şehrini kaldır"
                loading={removing}
                onClick={() => void handleRemove()}
              >
                Kaldır
              </Button>
            ) : null}
          </div>
        </div>
      ) : (
        <WeatherRowSkeleton />
      )}

      <WeatherLocationSheet
        open={open}
        onClose={close}
        current={location}
        save={save}
        returnFocusFallbackRef={actionRef}
      />
    </>
  );
}
