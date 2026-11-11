"use client";

import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { createPortal } from "react-dom";
import { lockPageScroll, unlockPageScroll, useLmReducedMotion } from "@/components/ui/glass";
import { openToastFocusables } from "@/components/ui/glass/focus-trap";
import { flowAriaLabel } from "@/lib/onboarding/intro-copy";
import { cn } from "@/lib/utils";
import { IntroControllerContext, flowId, type ActiveFlow, type IntroController } from "./intro-controller";
import styles from "./onboarding.module.css";

// Akış içeriği (adımlar, görseller, avatar) yalnız katman açılınca yüklenir: tanıtımları biten hesapta hiç indirilmez ve
// dashboard sayfalarının ilk JS'ine girmez. Yüklenirken katmanın zemini ve aurorası görünür (açılış solması bunu örter).
const IntroFlow = dynamic(() => import("./IntroFlow").then((mod) => mod.IntroFlow), {
  ssr: false,
  loading: () => null,
});

// Tam ekran onboarding katmanı (tanışma + sayfa tanıtımları + profil bilgisi). Kabukta toast sağlayıcısının içinde bağlıdır;
// katman body'ye portal edilir (kabuğun içerik katmanı isolation: isolate). role="dialog" + aria-modal, odak tuzağı,
// sayfa kaydırma kilidi. Açılış: solarak (lmFade); akış değişimi: içerik bulanıklaşıp kayar; kapanış: 380 ms solma.

// Akışın ortam ışığı (globals.css .lm-ambient): her tanıtım, tanıttığı sayfanın rengini taşır.
const FLOW_MOOD: Record<ActiveFlow["key"], string> = {
  welcome: "today",
  today: "today",
  plan: "plan",
  assistant: "assistant",
  nutrition: "nutrition",
  progress: "progress",
  edit: "settings",
};

const SCROLL_LOCK_ID = "onboarding-layer";
const FLOW_SWAP_MS = 260;
const CLOSE_MS = 400;

const focusableSelector = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

export function IntroHost() {
  const controller = useContext(IntroControllerContext);
  if (!controller) return null;
  return <IntroLayer controller={controller} />;
}

function IntroLayer({ controller }: { controller: IntroController }) {
  const { flow, setLayerOpen } = controller;
  const reduceMotion = useLmReducedMotion();
  const [shown, setShown] = useState<{ flow: ActiveFlow; entering: boolean } | null>(null);
  const [transition, setTransition] = useState<"none" | "leaving" | "closing">("none");
  const layerRef = useRef<HTMLDivElement>(null);

  const targetId = flow ? flowId(flow) : null;
  const shownId = shown ? flowId(shown.flow) : null;

  // Gösterilen akışı hedefe eşitler: ilk açılış hemen, akış değişimi çıkış animasyonundan sonra, kapanış solmadan sonra.
  useEffect(() => {
    if (targetId === shownId) {
      setTransition("none");
      return;
    }
    if (shownId === null) {
      if (flow) setShown({ flow, entering: false });
      return;
    }
    setTransition(targetId === null ? "closing" : "leaving");
    const timer = window.setTimeout(
      () => {
        setShown(flow ? { flow, entering: true } : null);
        setTransition("none");
      },
      reduceMotion ? 0 : targetId === null ? CLOSE_MS : FLOW_SWAP_MS,
    );
    return () => window.clearTimeout(timer);
  }, [flow, targetId, shownId, reduceMotion]);

  const open = shown !== null;

  useEffect(() => {
    setLayerOpen(open);
  }, [open, setLayerOpen]);

  useEffect(() => () => setLayerOpen(false), [setLayerOpen]);

  // Kaydırma kilidi, odak tuzağı ve Esc. Klavye olayı yakalama aşamasında ele alınır: katman bir panelin (Sheet) üstünde
  // açılırsa panelin Tab/Esc dinleyicisi odağı katmandan çalamaz. Layout effect: odağın döneceği öğe, adımın başlığı
  // odaklanmadan (çocukların passive effect'i) önce alınır; aksi halde dönüş hedefi katmanın kendi başlığı olurdu.
  useLayoutEffect(() => {
    if (!open) return;
    const layer = layerRef.current;
    const active = document.activeElement;
    const returnTo = active instanceof HTMLElement && active !== document.body && !layer?.contains(active) ? active : null;
    lockPageScroll(SCROLL_LOCK_ID);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (!layer) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        // Esc, akışın görünen kapatma kontrolüyle aynı işi yapar (profil düzenlemede Vazgeç; yükleme, okuma ya da kayıt
        // hatasında Atla / Şimdilik geç). Kayıt sürerken o kontrol etkisizse Esc de etkisizdir. Tanışma ve tanıtım
        // adımlarında kapatma kontrolü yoktur; onlar Atla/Devam ile ilerler. Kapanış solması sürerken yok sayılır.
        if (layer.hasAttribute("inert")) return;
        layer.querySelector<HTMLElement>("[data-intro-escape]:not([disabled])")?.click();
        return;
      }
      if (event.key !== "Tab") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      // Sekme sırası: katmanın öğeleri, sonra açık toast'ınkiler ("Geri al" katman açıkken de klavyeyle erişilebilir).
      const focusables = [
        ...Array.from(layer.querySelectorAll<HTMLElement>(focusableSelector)).filter(
          (element) => element.getClientRects().length > 0 && !element.closest("[inert]"),
        ),
        ...openToastFocusables(),
      ];
      if (focusables.length === 0) return;
      const active = document.activeElement as HTMLElement | null;
      const position = active ? focusables.indexOf(active) : -1;
      const next =
        position === -1
          ? event.shiftKey
            ? focusables[focusables.length - 1]
            : focusables[0]
          : focusables[(position + (event.shiftKey ? -1 : 1) + focusables.length) % focusables.length];
      next.focus();
    };

    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.removeEventListener("keydown", handleKeyDown, true);
      unlockPageScroll(SCROLL_LOCK_ID);
      // Odak açan öğeye döner. O öğe artık yoksa (ör. tanışmadan sonra Bugün'e geçildi, profil paneli kapandı) ya da
      // sayfa yüklenirken açıldıysa odak body'de kalmaz, sayfanın <main>'ine gider (sekme sırasına girmez).
      if (returnTo?.isConnected) returnTo.focus({ preventScroll: true });
      if (returnTo && document.activeElement === returnTo) return;
      const main = document.querySelector<HTMLElement>("main");
      if (!main) return;
      if (!main.hasAttribute("tabindex") && main.tabIndex < 0) main.setAttribute("tabindex", "-1");
      main.focus({ preventScroll: true });
    };
  }, [open]);

  if (!shown || typeof document === "undefined") return null;

  return createPortal(
    <div
      ref={layerRef}
      role="dialog"
      aria-modal="true"
      aria-label={flowAriaLabel(shown.flow.key)}
      className={cn("lm-root", styles.layer)}
      data-state={transition === "closing" ? "closing" : "open"}
      // Kapanış solması boyunca katman etkisizdir (klavye ve ekran okuyucu kapanan katmanda kalmaz).
      inert={transition === "closing"}
      data-intro-layer=""
      style={{ animation: "lmFade 420ms ease backwards" }}
    >
      {/* Aurora kaydırılan alanın dışındadır: kısa ekranda içerik kayarken lekeler ekrana sabit kalır. Dokunmatikte
          lekeler durur (--lm-drift: none, onboarding.module.css). */}
      <span aria-hidden="true" className={styles.blobs}>
        <span className={cn(styles.blob, styles.blob1)} style={{ animation: "var(--lm-drift, lmDriftA) 20s ease-in-out infinite alternate" }} />
        <span className={cn(styles.blob, styles.blob2)} style={{ animation: "var(--lm-drift, lmDriftB) 24s ease-in-out infinite alternate" }} />
        <span className={cn(styles.blob, styles.blob3)} style={{ animation: "var(--lm-drift, lmDriftC) 26s ease-in-out infinite alternate" }} />
        <span className={cn("lm-ambient", styles.ambient)} data-mood={FLOW_MOOD[shown.flow.key]} />
      </span>
      <div className={styles.scroller}>
        <IntroFlow
          key={flowId(shown.flow)}
          flow={shown.flow}
          controller={controller}
          entering={shown.entering}
          leaving={transition === "leaving"}
        />
      </div>
    </div>,
    document.body,
  );
}
