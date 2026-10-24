"use client";

import { useCallback, useState } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { cn } from "@/lib/utils";
import { Button } from "./Button";

export type ErrorNoticeSurface = "glass" | "none";

type ErrorNoticeProps = {
  /** Ne yüklenemedi (ör. "Görevler yüklenemedi."). Ham sunucu/RPC metni verilmez. */
  title: string;
  /** İkinci satır; ne yapılacağı. Kompakt olmayan notta varsayılan "Bağlantını kontrol edip tekrar dene.", null: gizli. */
  description?: string | null;
  onRetry?: () => void;
  /** Yeniden deneme sürüyor: düğme yerinde ve odakta kalır, spinner + "Yükleniyor…" gösterir. */
  retrying?: boolean;
  /**
   * glass = kendi cam kartı (sayfa düzeyi, zemin üstünde), none = yüzeysiz (kartı çağıran verir; ör. bir cam
   * kartın satırı; cam içinde cam yok).
   */
  surface?: ErrorNoticeSurface;
  /** Satır düzeyi (bir kartın içindeki tek bölümün hatası): küçük ikon, tek satır metin. */
  compact?: boolean;
  /** Metin role="alert" ile duyurulur. Ekran kendi canlı bölgesinden duyuruyorsa false (çift okuma olmasın). */
  announce?: boolean;
  /** Köşe yarıçapı (px; yalnız glass). */
  radius?: number;
  className?: string;
};

const defaultDescription = "Bağlantını kontrol edip tekrar dene.";

const surfaceClass: Record<ErrorNoticeSurface, string> = {
  glass: "glass-card",
  none: "",
};

/**
 * Okuma hatası notu (bütün ekranlarda tek kalıp): gül zeminli uyarı ikonu, başlık (+ açıklama) ve yenile ikonlu
 * "Tekrar dene". Sayfa düzeyinde surface="glass"; bir cam kartın içinde surface="none" (cam içinde cam yok).
 */
export function ErrorNotice({
  title,
  description,
  onRetry,
  retrying = false,
  surface = "glass",
  compact = false,
  announce = true,
  radius = 24,
  className,
}: ErrorNoticeProps) {
  const detail = description === undefined ? (compact ? null : defaultDescription) : description;

  return (
    <div
      className={cn(
        "flex flex-wrap items-center",
        compact ? "gap-x-[12px] gap-y-[8px]" : "gap-x-[16px] gap-y-[12px]",
        surfaceClass[surface],
        surface !== "none" && (compact ? "px-d-14 py-d-10" : "p-d-16"),
        className,
      )}
      style={surface === "none" ? undefined : { borderRadius: radius }}
    >
      <span
        aria-hidden="true"
        className={cn(
          "grid flex-none place-items-center bg-[var(--rose-soft)] text-[var(--rose-text)]",
          compact ? "size-[32px] rounded-[12px]" : "size-[44px] rounded-[16px]",
        )}
      >
        <SolarIcon name="danger-triangle" size={compact ? 18 : 22} />
      </span>
      {/* Kompakt not dar ekranda da tek satırda kalsın diye metin daha erken sarar (düğme alta inmez). */}
      <div role={announce ? "alert" : undefined} className={cn("min-w-0", compact ? "flex-[1_1_120px]" : "flex-[1_1_160px]")}>
        <p
          className={cn(
            "m-0 text-[var(--ink)]",
            compact ? "text-[14px] font-[600] leading-[20px]" : "text-[15px] font-[650] leading-[20px]",
          )}
        >
          {title}
        </p>
        {detail ? <p className={cn("lm-sub", compact && "mt-[2px] text-[13px] leading-[18px]")}>{detail}</p> : null}
      </div>
      {onRetry ? (
        // Yüklenirken düğme DOM'da ve odakta kalır (disabled odağı düşürürdü); loading tıklamayı yutar.
        <Button variant="tint" loading={retrying} aria-disabled={retrying || undefined} onClick={onRetry}>
          {retrying ? null : <SolarIcon name="refresh" size={18} />}
          {retrying ? "Yükleniyor…" : "Tekrar dene"}
        </Button>
      ) : null}
    </div>
  );
}

/**
 * "Tekrar dene" için deneme durumu: okuma sürerken true. Ekran notu `hata || retrying` iken gösterir; böylece veri
 * katmanı yeniden yüklerken hatayı temizlese de not (ve odaktaki düğme) yerinde kalır, sonuç gelince kalkar ya da kalır.
 */
export function useRetry(action: () => unknown) {
  const [retrying, setRetrying] = useState(false);

  const retry = useCallback(() => {
    if (retrying) return;
    setRetrying(true);
    void (async () => {
      try {
        await action();
      } catch {
        // Hata durumunu veri katmanı tutar; burada yalnız deneme biter.
      } finally {
        setRetrying(false);
      }
    })();
  }, [action, retrying]);

  return { retrying, retry };
}
