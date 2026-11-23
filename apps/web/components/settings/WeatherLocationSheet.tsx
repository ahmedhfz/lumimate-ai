"use client";

import { useRef, useState, type RefObject } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { prefersFieldAutofocus, useOpenSession } from "@/components/tasks/task-hooks";
import { Button, Sheet, TextField, useToast } from "@/components/ui/glass";
import { CC_BY_4_URL, GEONAMES_URL, OPEN_METEO_URL } from "@/lib/integrations/weather/attribution";
import { usePlaceSearch, type WeatherLocationApi } from "./use-weather-location";
import {
  PLACE_SEARCH_MAX_LENGTH,
  placeDetail,
  placeSearchAnnouncement,
  placeSearchHint,
  type WeatherPlaceView,
} from "./weather-location-model";
import styles from "./settings.module.css";

// Hava durumu şehri seçimi: arama alanı (yazdıkça, sunucu üzerinden Open-Meteo), sonuç listesi (ad + il, ülke; seçili
// şehir tikli), seçince kaydedip kapanır. Kaydetme hatası panelde kalır. Altta veri kaynakları ve lisans (CC BY 4.0).

function SourceLink({ href, children }: { href: string; children: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={styles.sourceLink}>
      {children}
      <span className="sr-only"> (yeni sekmede açılır)</span>
    </a>
  );
}

/** Veri kaynakları satırı (panelde ve Bağlantılar satırında aynı kural: bağlantılar, lisans). */
export function WeatherSources({ geocoding = false }: { geocoding?: boolean }) {
  const forecasts = (
    <p className={styles.sources}>
      Tahminler <SourceLink href={OPEN_METEO_URL}>Open-Meteo.com</SourceLink> · <SourceLink href={CC_BY_4_URL}>CC BY 4.0</SourceLink>
    </p>
  );
  if (!geocoding) return forecasts;
  // Panelde iki ayrı satır: tek cümle telefonda kendiliğinden kırılınca alt alta gelen bağlantıların büyütülmüş vuruş
  // alanları üst üste biniyordu; ayrı satırlarda alanlar satır arasının ortasında bölünür.
  return (
    <div className={styles.sourcesStack}>
      <p className={styles.sources}>
        Yer adları <SourceLink href={GEONAMES_URL}>GeoNames</SourceLink>
      </p>
      {forecasts}
    </div>
  );
}

function SheetBody({
  current,
  save,
  onClose,
  inputRef,
}: {
  current: WeatherPlaceView | null;
  save: WeatherLocationApi["save"];
  onClose: () => void;
  inputRef: RefObject<HTMLInputElement | null>;
}) {
  const { showToast } = useToast();
  const { query, setQuery, status, results, error, retry } = usePlaceSearch();
  const [savingId, setSavingId] = useState<number | null>(null);
  const [saveError, setSaveError] = useState("");
  const savingRef = useRef(false);
  const hint = placeSearchHint({ query, status, count: results.length });

  const choose = async (place: WeatherPlaceView) => {
    if (savingRef.current) return;
    if (place.id === current?.id) {
      onClose();
      return;
    }
    savingRef.current = true;
    setSavingId(place.id);
    setSaveError("");
    const result = await save(place.id);
    savingRef.current = false;
    setSavingId(null);
    if (!result.ok) {
      setSaveError(result.error);
      return;
    }
    onClose();
    showToast({ text: `Hava durumu şehri: ${result.data.label}`, kind: "done" });
  };

  return (
    <>
      <TextField
        ref={inputRef}
        label="Şehir ara"
        icon="magnifier"
        placeholder="Örn. İzmir"
        autoComplete="off"
        autoCapitalize="words"
        spellCheck={false}
        enterKeyHint="search"
        maxLength={PLACE_SEARCH_MAX_LENGTH}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        error={status === "error" ? error : null}
        hint={status === "error" ? null : hint}
        trailing={status === "loading" ? <span aria-hidden="true" className="lm-spin mr-[6px]" /> : null}
      />

      {status === "error" ? (
        <Button variant="ghost" className="-ml-[6px] mt-[2px] gap-[4px]" onClick={retry}>
          <SolarIcon name="restart" size={18} />
          Tekrar dene
        </Button>
      ) : null}

      <p className="sr-only" aria-live="polite">
        {placeSearchAnnouncement(status, results.length)}
      </p>

      {results.length > 0 ? (
        <ul aria-label="Şehirler" aria-busy={status === "loading" || undefined} className={styles.placeList}>
          {results.map((place) => {
            const detail = placeDetail(place);
            const selected = place.id === current?.id;
            const saving = savingId === place.id;
            return (
              <li key={place.id}>
                <button
                  type="button"
                  className={styles.opt}
                  aria-pressed={selected}
                  aria-label={selected ? `${place.label} (seçili)` : place.label}
                  aria-busy={saving || undefined}
                  disabled={savingId !== null && !saving}
                  onClick={() => void choose(place)}
                >
                  <span className="min-w-0 flex-1">
                    <span className={styles.optLabel}>{place.name}</span>
                    {detail ? <span className={styles.optDesc}>{detail}</span> : null}
                  </span>
                  {saving ? (
                    <span aria-hidden="true" className="lm-spin flex-none" />
                  ) : (
                    <span aria-hidden="true" className={styles.tick}>
                      <SolarIcon name="check" variant="bold" size={15} />
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}

      {saveError ? (
        <p role="alert" className="lm-err">
          {saveError}
        </p>
      ) : null}

      <WeatherSources geocoding />

      <Button variant="tint" size="lg" fullWidth className="mt-[16px] lg:hidden" onClick={onClose}>
        Vazgeç
      </Button>
    </>
  );
}

export function WeatherLocationSheet({
  open,
  onClose,
  current,
  save,
  returnFocusFallbackRef,
}: {
  open: boolean;
  onClose: () => void;
  current: WeatherPlaceView | null;
  save: WeatherLocationApi["save"];
  returnFocusFallbackRef?: RefObject<HTMLElement | null>;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  // Her açılış boş aramayla başlar (kapanış animasyonu sürerken yeniden açılsa da eski sonuç/hata kalmaz).
  const session = useOpenSession(open);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Hava durumu şehri"
      description="Lumi hava durumuna bu şehir için bakar. Yalnız şehir kaydedilir; cihazının konumu kullanılmaz."
      initialFocusRef={prefersFieldAutofocus() ? inputRef : undefined}
      returnFocusFallbackRef={returnFocusFallbackRef}
    >
      <SheetBody key={session} current={current} save={save} onClose={onClose} inputRef={inputRef} />
    </Sheet>
  );
}
