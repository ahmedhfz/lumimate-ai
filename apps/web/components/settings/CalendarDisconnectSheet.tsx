"use client";

import { useRef, useState, type RefObject } from "react";
import { useOpenSession } from "@/components/tasks/task-hooks";
import { Button, Sheet, useToast } from "@/components/ui/glass";
import { cn } from "@/lib/utils";
import { calendarRemoveToast, removeSheetCopy, type CalendarAccount } from "./calendar-connection-model";
import { EmailText } from "./EmailText";
import type { CalendarConnectionApi } from "./use-calendar-connection";

// Bir Google hesabını kaldırma onayı (LogoutSheet ve WeatherRemoveSheet deseni): soru panel başlığında, altında hangi
// hesabın kaldırılacağını söyleyen tek açıklama (varsayılan hesapsa yerine geçecek hesap da) ve iki düğme. "Vazgeç"
// hiçbir istek atmaz. Hata olursa panel açık kalır, hata panelde yazar. Başarıda panel kapanır ve hesabın e-postasıyla
// toast çıkar; Google'daki izin kaldırılamadıysa bölümde o hesap için kalıcı not görünür (veri katmanının
// revokeFailedEmails'i). Çift dokunuş iki istek atmaz (pendingRef).

function DisconnectSheetBody({
  account,
  disconnect,
  onClose,
}: {
  account: CalendarAccount;
  disconnect: CalendarConnectionApi["disconnect"];
  onClose: () => void;
}) {
  const { showToast } = useToast();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const pendingRef = useRef(false);

  const handleDisconnect = async () => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    setError("");
    const result = await disconnect(account.id);
    pendingRef.current = false;
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    // Hesabın satırı kalktığı için panelin odak dönüşü yedek hedefe ("Hesap ekle" ya da "Bağla") gider.
    onClose();
    const toast = calendarRemoveToast(result.data.email, result.data.revokeFailed);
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
          Kaldır
        </Button>
      </div>
    </>
  );
}

/** Kaldırılacak hesap ve panel açıldığı andaki hesap listesi (varsayılan hesabın yerine geçecek hesabı söylemek için). */
export type CalendarRemoveTarget = { account: CalendarAccount; accounts: readonly CalendarAccount[] };

export function CalendarDisconnectSheet({
  open,
  onClose,
  target,
  disconnect,
  returnFocusFallbackRef,
}: {
  open: boolean;
  onClose: () => void;
  /**
   * Açılışta çağıranın sabitlediği hedef. Kapanış geçişi sürerken de aynı kalır: kaldırma bitince liste değişir ama
   * kapanan panel aynı hesabı söylemeye devam eder.
   */
  target: CalendarRemoveTarget | null;
  disconnect: CalendarConnectionApi["disconnect"];
  returnFocusFallbackRef?: RefObject<HTMLElement | null>;
}) {
  // Her açılış taze başlar (kapanış animasyonu sürerken yeniden açılsa da eski hata metni kalmaz).
  const session = useOpenSession(open);
  const account = target?.account ?? null;
  const copy = target ? removeSheetCopy(target.account, target.accounts) : null;
  return (
    <Sheet
      open={open && Boolean(account)}
      onClose={onClose}
      title={copy?.title ?? "Google hesabı kaldırılsın\u00a0mı?"}
      description={
        copy ? (
          <span className="[overflow-wrap:anywhere]">
            <span className="font-medium text-[var(--ink)]">
              <EmailText text={copy.email} />
            </span>{" "}
            {/* Varsayılan hesap kaldırılırken açıklama yerine geçecek hesabın e-postasını da taşır. */}
            <EmailText text={copy.description} />
          </span>
        ) : null
      }
      returnFocusFallbackRef={returnFocusFallbackRef}
    >
      {account ? <DisconnectSheetBody key={session} account={account} disconnect={disconnect} onClose={onClose} /> : null}
    </Sheet>
  );
}
