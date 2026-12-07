"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { useOpenSession } from "@/components/tasks/task-hooks";
import { Button, Sheet, useToast } from "@/components/ui/glass";
import { connectSheetCopy, type CalendarConnectTarget } from "./calendar-connection-model";
import { EmailText } from "./EmailText";
import type { CalendarConnectionApi } from "./use-calendar-connection";

// Google'a gitmeden önceki kısa bilgilendirme. Üç iş için aynı panel: ilk hesabı bağlama (bugünkü "Bağla"), başka bir
// hesap ekleme ve bir hesabı yeniden bağlama / ona Google Görevler izni verme. Panel Lumi'nin ne yapıp ne yapmadığını ve
// Google'da kullanıcıyı bekleyen adımları (hesap seçimi, incelenmemiş uygulama uyarısı, izin kutuları) söyler. "Devam et"
// bağlanma adresini alıp Google'a gider; istek sürerken düğme meşguldür, hata olursa panel açık kalır ve toast çıkar.

function ConnectSheetBody({
  target,
  steps,
  stepsCaption,
  connect,
  onClose,
}: {
  target: CalendarConnectTarget;
  steps: string[];
  stepsCaption: string;
  connect: CalendarConnectionApi["connect"];
  onClose: () => void;
}) {
  const { showToast } = useToast();
  const [pending, setPending] = useState(false);
  const pendingRef = useRef(false);

  // Google'dan tarayıcının geri tuşuyla dönülürse sayfa önbellekten (bfcache) meşgul hâliyle gelebilir: düğme açılır.
  useEffect(() => {
    const handlePageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      pendingRef.current = false;
      setPending(false);
    };
    window.addEventListener("pageshow", handlePageShow);
    return () => window.removeEventListener("pageshow", handlePageShow);
  }, []);

  const handleContinue = async () => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    const result = await connect(target);
    // Başarıda sayfa Google'a gider; düğme meşgul kalır (çift istek olmasın).
    if (result.ok) return;
    pendingRef.current = false;
    setPending(false);
    if (!result.retryable) onClose();
    showToast({
      text: result.error,
      kind: "error",
      onRetry: result.retryable ? () => void handleContinue() : undefined,
    });
  };

  return (
    <>
      <p className="lm-cap mt-[2px]">{stepsCaption}</p>
      <ol className="m-0 mt-[8px] flex list-decimal flex-col gap-[8px] pl-[22px] text-lm-body text-[var(--ink)] marker:font-medium marker:text-[var(--ink2)]">
        {steps.map((step) => (
          <li key={step} className="pl-[2px]">
            {step}
          </li>
        ))}
      </ol>
      <div className="mt-[20px] flex gap-[8px] lg:gap-[10px]">
        <Button variant="tint" size="lg" className="flex-1 lg:flex-[1_1_auto]" onClick={onClose}>
          Vazgeç
        </Button>
        {/* Görünür etiket kısa: 320 px'te iki düğme yan yana sığsın (düğmeler satır kırmaz). Ad, Google'a gidildiğini söyler. */}
        <Button
          className="flex-1 lg:flex-[2_1_auto]"
          aria-label="Google'a devam et"
          loading={pending}
          onClick={() => void handleContinue()}
        >
          Devam et
          {pending ? null : <SolarIcon name="arrow-right-up" size={18} />}
        </Button>
      </div>
    </>
  );
}

export function CalendarConnectSheet({
  open,
  onClose,
  target,
  accountCount,
  connect,
  returnFocusFallbackRef,
}: {
  open: boolean;
  onClose: () => void;
  /** Panelin açtığı iş. Kapanış geçişi sürerken de aynı kalır (çağıran kapanınca sıfırlamaz). */
  target: CalendarConnectTarget;
  /** Bağlı hesap sayısı: ilk hesap ile "başka bir hesap ekle" metni ayrılır. */
  accountCount: number;
  connect: CalendarConnectionApi["connect"];
  /** Odağı açan düğme kalktıysa (ör. hesap listesi yenilendi) odağın döneceği yer. */
  returnFocusFallbackRef?: RefObject<HTMLElement | null>;
}) {
  // Her açılış taze başlar (kapanış animasyonu sürerken yeniden açılsa da eski meşgul durumu kalmaz).
  const session = useOpenSession(open);
  const copy = connectSheetCopy(target, accountCount);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={copy.title}
      description={
        copy.email ? (
          <>
            {/* Uzun adres dar ekranda satır kırabilsin; hesap adı açıklamanın öznesi olarak koyu yazılır. */}
            <span className="font-medium text-[var(--ink)] [overflow-wrap:anywhere]">
              <EmailText text={copy.email} />
            </span>{" "}
            {copy.description}
          </>
        ) : (
          copy.description
        )
      }
      returnFocusFallbackRef={returnFocusFallbackRef}
    >
      <ConnectSheetBody
        key={session}
        target={target}
        steps={copy.steps}
        stepsCaption={copy.stepsCaption}
        connect={connect}
        onClose={onClose}
      />
    </Sheet>
  );
}
