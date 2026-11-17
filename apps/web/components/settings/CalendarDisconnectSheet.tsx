"use client";

import { useRef, useState, type RefObject } from "react";
import { useOpenSession } from "@/components/tasks/task-hooks";
import { Button, Sheet, useToast } from "@/components/ui/glass";
import { cn } from "@/lib/utils";
import { calendarDisconnectToast } from "./calendar-connection-model";
import type { CalendarConnectionApi } from "./use-calendar-connection";

// Google Takvim bağlantısını kesme onayı (LogoutSheet deseni): soru panel başlığında, altında tek cümle ve iki düğme.
// Hata olursa panel açık kalır, hata panelde yazar. Başarıda panel kapanır ve toast çıkar; Google'daki izin
// kaldırılamadıysa bölümde kalıcı not görünür (veri katmanının revokeFailed'ı).

function DisconnectSheetBody({ disconnect, onClose }: { disconnect: CalendarConnectionApi["disconnect"]; onClose: () => void }) {
  const { showToast } = useToast();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const pendingRef = useRef(false);

  const handleDisconnect = async () => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    setError("");
    const result = await disconnect();
    pendingRef.current = false;
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onClose();
    const toast = calendarDisconnectToast(result.data.revokeFailed);
    showToast({ text: toast.text, kind: toast.kind });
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
        <Button variant="danger" className="flex-1 lg:flex-[2_1_auto]" loading={pending} onClick={() => void handleDisconnect()}>
          Bağlantıyı kes
        </Button>
      </div>
    </>
  );
}

export function CalendarDisconnectSheet({
  open,
  onClose,
  disconnect,
  returnFocusFallbackRef,
}: {
  open: boolean;
  onClose: () => void;
  disconnect: CalendarConnectionApi["disconnect"];
  returnFocusFallbackRef?: RefObject<HTMLElement | null>;
}) {
  // Her açılış taze başlar (kapanış animasyonu sürerken yeniden açılsa da eski hata metni kalmaz).
  const session = useOpenSession(open);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Google Takvim bağlantısı kesilsin mi?"
      description="Lumi takvimini artık göremez ve yazamaz; etkinlikler Plan ve Bugün'den kalkar. Google'daki etkinliklerin silinmez."
      returnFocusFallbackRef={returnFocusFallbackRef}
    >
      <DisconnectSheetBody key={session} disconnect={disconnect} onClose={onClose} />
    </Sheet>
  );
}
