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
import { useLmReducedMotion } from "./reduced-motion";
import { lockPageScroll, unlockPageScroll } from "./scroll-lock";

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

// Açık panel yığını: Esc yalnız en üstteki paneli kapatır; html[data-sheet-open] son panel kapanınca kalkar.
// Kaydırma kilidi komut paletiyle ortak yardımcıdadır (scroll-lock.ts).
const openStack: string[] = [];

function lockPage(id: string) {
  if (openStack.includes(id)) return;
  if (openStack.length === 0) document.documentElement.dataset.sheetOpen = "true";
  openStack.push(id);
  lockPageScroll(id);
}

function unlockPage(id: string) {
  const index = openStack.indexOf(id);
  if (index < 0) return;
  openStack.splice(index, 1);
  if (openStack.length === 0) delete document.documentElement.dataset.sheetOpen;
  unlockPageScroll(id);
}

/**
 * Panel olmayan tam ekran katman (ör. öğün kamerası) açık panel yığınına katılır: Esc yalnız en üstteki katmanı
 * kapatır, alttaki panelin Tab tuzağı devre dışı kalır ve odak katmanın içinde döner. Bu katmanın üstünde açılan panel
 * `elevated` verilir.
 */
export function useOverlayLayer(open: boolean, onEscape: () => void, containerRef: RefObject<HTMLElement | null>) {
  const layerId = useId();
  const onEscapeRef = useRef(onEscape);

  useEffect(() => {
    onEscapeRef.current = onEscape;
  }, [onEscape]);

  useEffect(() => {
    if (!open) return;
    lockPage(layerId);
    const handleKeyDown = (event: KeyboardEvent) => {
      if (openStack[openStack.length - 1] !== layerId) return;
      if (event.key === "Escape") {
        event.preventDefault();
        onEscapeRef.current();
        return;
      }
      const container = containerRef.current;
      if (event.key !== "Tab" || !container) return;
      const focusables = focusableIn(container);
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (!container.contains(active) || (event.shiftKey && active === first) || (!event.shiftKey && active === last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      unlockPage(layerId);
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

const focusableSelector = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

function focusableIn(container: HTMLElement) {
  return Array.from(container.querySelectorAll<HTMLElement>(focusableSelector)).filter(
    (element) => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== "hidden",
  );
}

// Panel: <1024 alttan cam panel (tutamaç + scrim, aşağı sürükleyince kapanır), ≥1024 ortalı cam diyalog.
// body'ye portal, role="dialog" + aria-modal, odak tuzağı, Esc kapatır, kapanınca odak geri döner.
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

  // Açılış: önce kapalı durumda bağla, bir kare sonra "open" ile geçişi başlat. Kapanış: geçiş bitince kaldır.
  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    setVisible(false);
    const timer = window.setTimeout(() => setMounted(false), reduceMotion ? 0 : 600);
    return () => window.clearTimeout(timer);
  }, [open, reduceMotion]);

  useEffect(() => {
    if (!open || !mounted) return;
    const panel = panelRef.current;
    if (!panel) return;
    // Kapalı durumun hesaplanmış stili geçişin başlangıcı olsun.
    panel.getBoundingClientRect();
    const frame = window.requestAnimationFrame(() => setVisible(true));
    return () => window.cancelAnimationFrame(frame);
  }, [open, mounted]);

  // Odak, Esc, Tab tuzağı ve sayfa kaydırma kilidi (yalnız açıkken).
  useEffect(() => {
    if (!open || !mounted) return;
    const panel = panelRef.current;
    if (!panel) return;

    // body odak dönüş hedefi sayılmaz; kapanışta yedek hedefe (sayfanın <main>'i) gidilir.
    const active = document.activeElement;
    returnFocusRef.current = active instanceof HTMLElement && active !== document.body ? active : null;
    lockPage(stackId);
    (initialFocusRef?.current ?? panel).focus({ preventScroll: true });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (openStack[openStack.length - 1] !== stackId) return;
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const focusables = focusableIn(panel);
      if (focusables.length === 0) {
        event.preventDefault();
        panel.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (!panel.contains(active)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && (active === first || active === panel)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      unlockPage(stackId);
      // Odak açan öğeye döner. O öğe aynı commit'te kalktıysa (ör. iyimser silinen görev satırı) ya da artık
      // odaklanamıyorsa odak yedek hedefe gider; kapanmakta olan (inert) panelde ya da body'de kalmaz.
      const target = returnFocusRef.current;
      if (target?.isConnected) target.focus({ preventScroll: true });
      if (!target || document.activeElement !== target) focusFallback(returnFocusFallbackRef);
    };
  }, [open, mounted, stackId, initialFocusRef, returnFocusFallbackRef]);

  // Bileşen açıkken kaldırılırsa kilit kalmasın.
  useEffect(() => () => unlockPage(stackId), [stackId]);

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
    // Kapanış geçişi sürerken (open=false, ~600 ms) panel inert: odak alamaz, tıklanamaz, ekran okuyucu atlar.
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
        <button
          type="button"
          className="lm-sheet-handle"
          aria-label="Paneli kapat"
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
        <div className="flex items-center gap-[10px]">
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
          <p id={descriptionId} className="lm-sub mt-[6px] leading-[20px]">
            {description}
          </p>
        ) : null}
        <div className="mt-[14px]">{children}</div>
      </section>
    </div>,
    document.body,
  );
}
