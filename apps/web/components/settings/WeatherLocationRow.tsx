"use client";

import { useCallback, useRef, useState } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { Button, ErrorNotice, useRetry } from "@/components/ui/glass";
import { cn } from "@/lib/utils";
import type { WeatherLocationApi } from "./use-weather-location";
import { weatherRowView, weatherServiceName } from "./weather-location-model";
import { WeatherLocationSheet, WeatherSources } from "./WeatherLocationSheet";
import { WeatherRemoveSheet } from "./WeatherRemoveSheet";
import styles from "./settings.module.css";

// Ayarlar → AI → Bağlantılar: hava durumu satırı (Google Takvim satırıyla aynı kalıp: ikon, ad + durum, eylem). Şehir
// yoksa "Şehir seç", varsa şehir ve "Değiştir" + ikincil sakin "Kaldır". "Kaldır" önce onay panelini açar (takvimdeki
// "Bağlantıyı kaldır" gibi); onaydan sonra toast'ta "Geri al". Altında veri kaynağı ve lisans bağlantısı (Open-Meteo,
// CC BY 4.0). Yüklenirken iskelet, okunamazsa kompakt hata notu ("Tekrar dene").

type OpenSheet = "location" | "remove" | null;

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
  const { status, location, reload, save } = weather;
  const { retrying, retry } = useRetry(reload);
  const [sheet, setSheet] = useState<OpenSheet>(null);
  const actionRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setSheet(null), []);

  const showError = status === "error" || (retrying && status === "loading");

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
              onClick={() => setSheet("location")}
            >
              {view.actionLabel}
            </Button>
            {view.removable ? (
              <Button
                variant="ghost"
                className="px-[10px] text-[var(--ink2)]"
                aria-haspopup="dialog"
                aria-label="Hava durumu şehrini kaldır"
                onClick={() => setSheet("remove")}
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
        open={sheet === "location"}
        onClose={close}
        current={location}
        save={save}
        returnFocusFallbackRef={actionRef}
      />
      {/* Kaldırınca satırdaki "Kaldır" kalkar: odak birincil düğmeye ("Şehir seç") döner. */}
      <WeatherRemoveSheet open={sheet === "remove"} onClose={close} weather={weather} returnFocusFallbackRef={actionRef} />
    </>
  );
}
