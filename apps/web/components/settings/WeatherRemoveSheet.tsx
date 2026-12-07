"use client";

import { useRef, useState, type RefObject } from "react";
import { useOpenSession } from "@/components/tasks/task-hooks";
import { Button, Sheet, useToast } from "@/components/ui/glass";
import { cn } from "@/lib/utils";
import type { WeatherLocationApi } from "./use-weather-location";

// Hava durumu şehrini kaldırma onayı (CalendarDisconnectSheet ve LogoutSheet deseni): soru panel başlığında, altında tek
// cümle ve iki düğme. "Vazgeç" hiçbir istek atmaz. Hata olursa panel açık kalır, hata panelde yazar. Başarıda panel
// kapanır ve "Geri al"lı toast çıkar (eski şehir yeniden kaydedilir).

type WeatherRemoveApi = Pick<WeatherLocationApi, "location" | "remove" | "save">;

function RemoveSheetBody({ weather, onClose }: { weather: WeatherRemoveApi; onClose: () => void }) {
  const { showToast } = useToast();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const pendingRef = useRef(false);

  const handleRemove = async () => {
    const previous = weather.location;
    if (pendingRef.current || !previous) return;
    pendingRef.current = true;
    setPending(true);
    setError("");
    const result = await weather.remove();
    pendingRef.current = false;
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    // Satırdaki "Kaldır" kalktığı için panelin odak dönüşü yedek hedefe ("Şehir seç") gider.
    onClose();
    showToast({
      text: "Hava durumu şehri kaldırıldı",
      kind: "delete",
      onUndo: () => {
        void weather.save(previous.id).then((restored) => {
          if (!restored.ok) showToast({ text: restored.error, kind: "error" });
        });
      },
    });
  };

  return (
    <>
      {error ? (
        <p role="alert" className="lm-err">
          {error}
        </p>
      ) : null}
      {/* Açıklama panelin description'ındadır (aria-describedby); düğmeler ona LogoutSheet'teki aralıkla (≈18 px) yaslanır. */}
      <div className={cn("flex gap-[8px] lg:gap-[10px]", error ? "mt-[14px]" : "mt-[4px] lg:mt-[6px]")}>
        <Button variant="tint" size="lg" className="flex-1 lg:flex-[1_1_auto]" onClick={onClose}>
          Vazgeç
        </Button>
        <Button variant="danger" className="flex-1 lg:flex-[2_1_auto]" loading={pending} onClick={() => void handleRemove()}>
          Kaldır
        </Button>
      </div>
    </>
  );
}

export function WeatherRemoveSheet({
  open,
  onClose,
  weather,
  returnFocusFallbackRef,
}: {
  open: boolean;
  onClose: () => void;
  weather: WeatherRemoveApi;
  returnFocusFallbackRef?: RefObject<HTMLElement | null>;
}) {
  // Her açılış taze başlar (kapanış animasyonu sürerken yeniden açılsa da eski hata metni kalmaz).
  const session = useOpenSession(open);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Hava durumu şehri kaldırılsın mı?"
      description="Lumi hava durumuna bakarken şehri sana sorar. İstediğin zaman yeniden seçebilirsin."
      returnFocusFallbackRef={returnFocusFallbackRef}
    >
      <RemoveSheetBody key={session} weather={weather} onClose={onClose} />
    </Sheet>
  );
}
