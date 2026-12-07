"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { SolarIcon } from "@/components/icons/solar";
import { cn } from "@/lib/utils";
import { handleTrapTab } from "./focus-trap";
import { isTopLayer, pushLayer, removeLayer } from "./overlay-stack";
import { useLmReducedMotion } from "./reduced-motion";

type SheetProps = {
  open: boolean;
  onClose: () => void;
  /** Panel başlığı (h2). Düz metin değilse ariaLabel verin. */
  title: ReactNode;
  ariaLabel?: string;
  /** Başlığın altında kısa açıklama (aria-describedby). */
  description?: ReactNode;
  /** Başlık satırına ek (ör. durum chip'i). */
  headerExtra?: ReactNode;
  /** ≥1024 diyalog genişliği: md 520px, lg 640px. */
  size?: "md" | "lg";
  /** Açılınca odaklanacak eleman; yoksa panelin kendisi odaklanır (başlık okunur). */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /**
   * Kapanınca odağı açan öğe DOM'dan kalkmışsa (ör. silinen görevin satırı) odağın gideceği yer.
   * Verilmezse ya da o da bağlı değilse sayfanın <main> öğesi odaklanır.
   */
  returnFocusFallbackRef?: RefObject<HTMLElement | null>;
  /** Tam ekran bir katmanın (useOverlayLayer, ör. öğün kamerası) üstünde açılan panel. */
  elevated?: boolean;
  className?: string;
  children: ReactNode;
};

/**
 * Panel olmayan tam ekran katman (ör. öğün kamerası) açık panel yığınına katılır (overlay-stack.ts): Esc ve Android geri
 * hareketi yalnız en üstteki katmanı kapatır (`onClose`), alttaki panelin Tab tuzağı devre dışı kalır ve odak katmanın
 * içinde (ve açık toast'ın "Geri al"ında) döner. Bu katmanın üstünde açılan panel `elevated` verilir.
 */
export function useOverlayLayer(open: boolean, onClose: () => void, containerRef: RefObject<HTMLElement | null>) {
  const layerId = useId();
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    pushLayer(layerId, () => onCloseRef.current());
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!isTopLayer(layerId)) return;
      if (event.key === "Escape") {
        // preventDefault: Esc kapatma isteği (CloseWatcher) olarak ikinci kez işlenmez.
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      const container = containerRef.current;
      if (event.key !== "Tab" || !container) return;
      handleTrapTab(event, container);
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      removeLayer(layerId);
    };
  }, [open, layerId, containerRef]);
}

/**
 * Dönüş hedefi kopmuşsa: verilen yedek, yoksa sayfanın <main>'i (programla odaklanabilir yapılır, sekme sırasına girmez).
 * Ref kapanış anında okunur (yedek öğe panel açıkken yeniden render edilmiş olabilir).
 */
function focusFallback(fallbackRef: RefObject<HTMLElement | null> | undefined) {
  const fallback = fallbackRef?.current;
  const target = fallback?.isConnected ? fallback : document.querySelector<HTMLElement>("main");
  if (!target) return;
  if (!target.hasAttribute("tabindex") && target.tabIndex < 0) target.setAttribute("tabindex", "-1");
  target.focus({ preventScroll: true });
}

/**
 * <1024 açılışın başlangıç noktası (globals.css `.lm-sheet`, `--lm-sheet-offset`): boyunun %115'i kadar aşağısı, geçiş
 * başlamadan ölçülüp px olarak sabitlenir. Yüzde değer panel boyu değişince yeniden hesaplanır: içeriği açılırken gelen
 * panel (öğün eklemenin "Son yediklerin"/kayıtlı listeleri) geçiş sürerken uzayınca başlangıç noktası da uzuyor, panel
 * önce aşağı sıçrayıp sonra tepeye çıkıyordu. px değerle uzayan panel yalnız yukarı, gittiği yöne kayar. Kapanışta
 * değer kaldırılır (yüzdeye döner): klavye kapanırken uzayan panel yine tamamen ekranın dışına iner.
 *
 * Yüzdeden px'e geçiş geçişsiz yapılır: aksi halde bu değişiklik kendisi bir geçiş başlatıyor, hemen ardından gelen
 * açılış geçişi o geçişin o anki değerinden (yüzde + px karışımı) başlıyor ve yüzde payı yine boya bağlı kalıyordu
 * (canlıda 115% × yeni boy kadar aşağı sıçrama sürdü).
 */
function pinOpeningOffset(panel: HTMLElement) {
  panel.style.setProperty("transition", "none");
  const height = panel.getBoundingClientRect().height;
  panel.style.setProperty("--lm-sheet-offset", `${Math.ceil(height * 1.15)}px`);
  panel.getBoundingClientRect();
  panel.style.removeProperty("transition");
}

// Panel: <1024 alttan cam panel (tutamaç + scrim, aşağı sürükleyince kapanır), ≥1024 ortalı cam diyalog. Her genişlikte
// başlığın sağında kapat (X) düğmesi vardır; tutamaç yalnız işaretçiyle çekme/dokunma tutacağıdır (sekme sırasına ve
// ekran okuyucuya girmez, erişilebilir kapatma X'tir).
// Başlık bölgesi (lm-sheet-head) sabit, içerik (lm-sheet-body) kendi içinde kayar; panelin kaydırma kabı gövdedir.
// body'ye portal, role="dialog" + aria-modal, odak tuzağı (açık toast'ın "Geri al"ı dahil), Esc ve Android geri hareketi
// (overlay-stack.ts) kapatır, kapanınca odak geri döner. Bütün kapatma yolları aynı `onClose`'u çağırır.
export function Sheet({
  open,
  onClose,
  title,
  ariaLabel,
  description,
  headerExtra,
  size = "md",
  initialFocusRef,
  returnFocusFallbackRef,
  elevated = false,
  className,
  children,
}: SheetProps) {
  const reduceMotion = useLmReducedMotion();
  // Portal yalnız istemcide bağlanır (hidrasyon sırasında portal render edilmez).
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);
  const panelRef = useRef<HTMLElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const dragRef = useRef<{ startY: number; startTime: number; dy: number; pointerId: number } | null>(null);
  const suppressClickRef = useRef(false);
  const stackId = useId();
  const titleId = `${stackId}-title`;
  const descriptionId = `${stackId}-description`;

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Açılış: önce kapalı durumda bağla, bir kare sonra "open" ile geçişi başlat. Kapanış: aşağıdaki etki, geçiş bitince
  // kaldırır.
  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    // Kapanış yüzdeyle hedeflenir: kapanırken boy değişse de (klavye kapanınca panel uzar) panel ekranın dışına iner.
    panelRef.current?.style.removeProperty("--lm-sheet-offset");
    setVisible(false);
  }, [open]);

  // Kapanış geçişi bitince (kapalı durum işlendikten sonra) kaldırılır. Bekleme duvar saatiyle değil, geçişin kendisiyle
  // yapılır (Animation.finished): klavye açıkken X'e basınca klavye de kapanır, pencere büyür ve tarayıcı yeni boyda kare
  // üretene kadar (yavaş cihazda 1-2 sn) ana iş parçacığının animasyon saati durur; geçiş başlamamışken sabit süreli yedek
  // paneli kaldırıyor, panel kaymadan birden kayboluyordu. Geçiş yerine yenisi gelirse (ör. boyut değişimi) onu bekler;
  // geçiş yoksa (görünmeden kapanan panel, hareketi azalt) hemen kaldırır. Kare hiç gelmezse 4 sn sonra yine kaldırır.
  useEffect(() => {
    if (open || visible || !mounted) return;
    const panel = panelRef.current;
    let cancelled = false;
    const unmount = () => {
      if (!cancelled) setMounted(false);
    };
    const waitForClose = () => {
      if (cancelled) return;
      const running = (panel?.getAnimations() ?? []).filter(
        (animation) =>
          (animation as CSSTransition).transitionProperty === "transform" && animation.playState !== "finished",
      );
      if (reduceMotion || running.length === 0) {
        unmount();
        return;
      }
      void Promise.allSettled(running.map((animation) => animation.finished)).then(waitForClose);
    };
    waitForClose();
    const safety = window.setTimeout(unmount, 4000);
    return () => {
      cancelled = true;
      window.clearTimeout(safety);
    };
  }, [open, visible, mounted, reduceMotion]);

  useEffect(() => {
    if (!open || !mounted) return;
    const panel = panelRef.current;
    if (!panel) return;
    // Kapalı durumun hesaplanmış stili geçişin başlangıcı olsun; başlangıç px olarak sabitlenir (pinOpeningOffset, stili
    // kendisi hesaplatır).
    pinOpeningOffset(panel);
    const frame = window.requestAnimationFrame(() => setVisible(true));
    return () => window.cancelAnimationFrame(frame);
  }, [open, mounted]);

  // Odak, Esc, geri hareketi, Tab tuzağı ve sayfa kaydırma kilidi (yalnız açıkken).
  useEffect(() => {
    if (!open || !mounted) return;
    const panel = panelRef.current;
    if (!panel) return;

    // body odak dönüş hedefi sayılmaz; kapanışta yedek hedefe (sayfanın <main>'i) gidilir.
    const active = document.activeElement;
    returnFocusRef.current = active instanceof HTMLElement && active !== document.body ? active : null;
    pushLayer(stackId, () => onCloseRef.current());
    (initialFocusRef?.current ?? panel).focus({ preventScroll: true });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (!isTopLayer(stackId)) return;
      if (event.key === "Escape") {
        // preventDefault: Esc kapatma isteği (CloseWatcher) olarak ikinci kez işlenmez.
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      // Sekme sırası: panelin öğeleri, sonra açık toast (panelde silinen öğenin "Geri al"ı); sondan başa sarar.
      if (!handleTrapTab(event, panel)) {
        event.preventDefault();
        panel.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      removeLayer(stackId);
      // Odak açan öğeye döner. O öğe aynı commit'te kalktıysa (ör. iyimser silinen görev satırı) ya da artık
      // odaklanamıyorsa odak yedek hedefe gider; kapanmakta olan (inert) panelde ya da body'de kalmaz.
      const target = returnFocusRef.current;
      if (target?.isConnected) target.focus({ preventScroll: true });
      if (!target || document.activeElement !== target) focusFallback(returnFocusFallbackRef);
    };
  }, [open, mounted, stackId, initialFocusRef, returnFocusFallbackRef]);

  // Bileşen açıkken kaldırılırsa kilit (ve geri hareketi izleyicisi) kalmasın.
  useEffect(() => () => removeLayer(stackId), [stackId]);

  // Mobil: tutamaçtan aşağı sürükleyince kapanır (96px ya da hızlı fırlatma).
  const handlePointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    dragRef.current = { startY: event.clientY, startTime: event.timeStamp, dy: 0, pointerId: event.pointerId };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    const panel = panelRef.current;
    if (!drag || !panel || drag.pointerId !== event.pointerId) return;
    drag.dy = Math.max(0, event.clientY - drag.startY);
    if (drag.dy > 4) {
      panel.dataset.dragging = "true";
      panel.style.transform = `translateY(${drag.dy}px)`;
    }
  };

  const handlePointerEnd = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    const panel = panelRef.current;
    dragRef.current = null;
    if (!drag || !panel || drag.pointerId !== event.pointerId) return;
    delete panel.dataset.dragging;
    panel.style.transform = "";
    if (drag.dy <= 4) return;
    suppressClickRef.current = true;
    const velocity = drag.dy / Math.max(1, event.timeStamp - drag.startTime);
    if (drag.dy > 96 || velocity > 0.6) onCloseRef.current();
  };

  if (!mounted || typeof document === "undefined") return null;
  const state = visible ? "open" : "closed";

  return createPortal(
    // Kapanış geçişi sürerken (open=false, geçiş bitene kadar) panel inert: odak alamaz, tıklanamaz, ekran okuyucu atlar.
    <div className={cn("lm-root", elevated && "lm-root-elevated")} inert={!open}>
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        className="lm-scrim"
        data-state={state}
        onClick={() => onCloseRef.current()}
      />
      <section
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={ariaLabel ? undefined : titleId}
        aria-label={ariaLabel}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        data-state={state}
        data-size={size}
        className={cn("lm-sheet glass-card lm-glass-live", className)}
      >
        {/* Başlık bölgesi kaymaz: uzun panelde de tutamaç, başlık, ek ve kapat (X) hep görünür. Tutamaç X'in işaretçi
            kopyasıdır (çekerek ya da dokunarak kapatır): ekran okuyucu ve klavye iki kapatma düğmesi duymasın diye
            perde gibi gizlidir. */}
        <div className="lm-sheet-head">
          <button
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            className="lm-sheet-handle"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
            onClick={() => {
              if (suppressClickRef.current) {
                suppressClickRef.current = false;
                return;
              }
              onCloseRef.current();
            }}
          >
            <span aria-hidden="true" />
          </button>
          <div className="lm-sheet-row flex items-center gap-[10px]">
            <h2 id={titleId} className="lm-sheet-title">
              {title}
            </h2>
            {headerExtra}
            <button
              type="button"
              className="lm-ib glass-tint lm-hv lm-sheet-close"
              aria-label="Kapat"
              onClick={() => onCloseRef.current()}
            >
              <SolarIcon name="close" size={16} />
            </button>
          </div>
          {description ? (
            <p id={descriptionId} className="lm-sub mt-[6px]">
              {description}
            </p>
          ) : null}
        </div>
        {/* Kaydırma alanı: içerik yalnız burada kayar. İç boşluk panelin eski dolgusuyla aynıdır (yanlar 18/24, alt 20/24);
            panel kenarına uzanan öğelerin negatif kenar boşlukları (ör. yapışkan alt çubuk) buna göre kalır. */}
        <div className="lm-sheet-body">{children}</div>
      </section>
    </div>,
    document.body,
  );
}
