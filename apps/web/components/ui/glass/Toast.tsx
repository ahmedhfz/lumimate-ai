"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { SolarIcon } from "@/components/icons/solar";
import { cn } from "@/lib/utils";
import { toastAnnouncement, toastDurationMs, type ToastActionKind } from "./toast-model";

export type ToastKind = "done" | "delete" | "info" | "calendar" | "error";

export type ToastOptions = {
  text: string;
  /** done = tamamlandı/kaydedildi, delete = silindi, calendar = ertelendi/tarih, info = bilgi, error = işlem olmadı. */
  kind?: ToastKind;
  /** Verilirse "Geri al" butonu çıkar; tıklanınca çağrılır ve toast kapanır. */
  onUndo?: () => void;
  undoLabel?: string;
  /** Verilirse (ve onUndo yoksa) "Tekrar dene" butonu çıkar: başarısız işlemi yeniden başlatır, toast kapanır. */
  onRetry?: () => void;
  retryLabel?: string;
  /** Düğmesiz kısa onay (3 sn), ör. "Görev geri yüklendi". */
  short?: boolean;
  /** Toast kapanınca bir kez çağrılır: süre doldu, kapatıldı, düğmeye basıldı ya da yeni toast yerini aldı. */
  onClose?: () => void;
};

type ToastContextValue = {
  /** Tek toast: yenisi öncekinin yerini alır, 5 sn ("Geri al"lı toast 10 sn) sonra kapanır. */
  showToast: (options: ToastOptions) => void;
  dismissToast: () => void;
};

type ActiveToast = Required<Pick<ToastOptions, "text" | "kind">> & {
  id: number;
  action: { label: string; kind: ToastActionKind; run: () => void } | null;
  short: boolean;
};

function toastAction(options: ToastOptions): ActiveToast["action"] {
  if (options.onUndo) return { label: options.undoLabel ?? "Geri al", kind: "undo", run: options.onUndo };
  if (options.onRetry) return { label: options.retryLabel ?? "Tekrar dene", kind: "retry", run: options.onRetry };
  return null;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) throw new Error("useToast, ToastProvider içinde kullanılmalı.");
  return context;
}

function MobileIcon({ kind }: { kind: ToastKind }) {
  if (kind === "done") return <SolarIcon name="check" variant="bold" size={16} />;
  if (kind === "delete") return <SolarIcon name="trash-bin-minimalistic" size={16} />;
  if (kind === "error") return <SolarIcon name="danger-triangle" size={17} />;
  return <SolarIcon name="info-circle" size={17} />;
}

function DesktopIcon({ kind }: { kind: ToastKind }) {
  if (kind === "done") return <SolarIcon name="check-circle" size={18} />;
  if (kind === "delete") return <SolarIcon name="trash-bin-trash" size={18} />;
  if (kind === "calendar") return <SolarIcon name="calendar" size={18} />;
  if (kind === "error") return <SolarIcon name="danger-triangle" size={18} />;
  return <SolarIcon name="info-circle" size={18} />;
}

type ToastProviderProps = {
  children: ReactNode;
  /**
   * Mobilde (<1024) toast'ın alttan uzaklığı (px). Alt nav görünürken 98 (nav'ın üstü), nav yoksa 24.
   * ≥1024'te toast her zaman sağ alttadır.
   */
  mobileBottomOffset?: number;
};

/** Görünen toast'ın alttan kapladığı yükseklik (alttan uzaklık + toast); kabuk sayfa sonuna pay ekler (shell.module.css). */
const RESERVE_VAR = "--lm-toast-reserve";

/** ≥1024: toast'ın alttan uzaklığı (globals.css `.lm-toast-wrap`, varsayılan 24 px); örtülmeyecek alan varsa yazılır. */
const LIFT_VAR = "--lm-toast-lift";
const DESKTOP_QUERY = "(min-width: 1024px)";
/** ≥1024 toast'ın pencere kenarlarına uzaklığı (sağ ve alt) ve kaçındığı alanla arasındaki boşluk. */
const DESKTOP_EDGE = 24;
const AVOID_GAP = 8;

// Genel toast (tek bileşen): mobilde alt nav'ın üstünde ortalı (panel açıkken ekranın tepesinde),
// ≥1024 sağ altta; 5 sn (düğmeli 10 sn, kısa onay 3 sn); isteğe bağlı "Geri al" ya da "Tekrar dene".
// Üzerine gelince/odaklanınca süre durur.
// Panel (Sheet) açıkken toast panelin Tab tuzağına katılır (focus-trap.ts); toast'tan düğmeyle çıkınca odak geldiği yere döner.
export function ToastProvider({ children, mobileBottomOffset = 98 }: ToastProviderProps) {
  const [toast, setToast] = useState<ActiveToast | null>(null);
  const [visible, setVisible] = useState(false);
  const [portalReady, setPortalReady] = useState(false);
  const [paused, setPaused] = useState(false);
  const toastRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const sequenceRef = useRef(0);
  const onCloseRef = useRef<(() => void) | null>(null);
  // Klavyeyle toast'a gelinen öğe: "Geri al"/kapat sonrası odak kapanan toast'ta kalmaz, oraya döner.
  const returnFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => setPortalReady(true), []);

  // Görünen toast'ı kapatır ve kapanış geri çağrısını bir kez çalıştırır.
  const closeToast = useCallback(() => {
    setVisible(false);
    const onClose = onCloseRef.current;
    onCloseRef.current = null;
    onClose?.();
  }, []);

  const showToast = useCallback((options: ToastOptions) => {
    // Yerini alan toast'ın kapanışı da bildirilir.
    const previousOnClose = onCloseRef.current;
    onCloseRef.current = options.onClose ?? null;
    previousOnClose?.();
    sequenceRef.current += 1;
    setToast({
      id: sequenceRef.current,
      text: options.text,
      kind: options.kind ?? "info",
      action: toastAction(options),
      short: Boolean(options.short),
    });
    setVisible(true);
    // Yeni toast süresini baştan sayar (önceki toast'tan kalan hover/odak duraklatması taşınmaz).
    setPaused(false);
  }, []);

  // Otomatik kapanma: her yeni toast süreyi baştan başlatır; fare üstündeyken ya da odaktayken bekler.
  useEffect(() => {
    if (!visible || paused || !toast) return;
    const timer = window.setTimeout(closeToast, toastDurationMs(toast.action !== null, toast.short));
    return () => window.clearTimeout(timer);
  }, [visible, paused, toast, closeToast]);

  // Telefonda toast tam genişlikte nav'ın üstünde durur; sayfa sonundaki son satır altında kalır ve kaydırarak da
  // çıkmazdı. Görünürken html'e `data-toast-open` ve kapladığı alt yüksekliği (`--lm-toast-reserve`) yazar; kabuk sayfa
  // sonuna o kadar pay ekler (shell.module.css; yalnız <1024). Sayfa zaten sondaysa eklenen pay kadar kaydırılır
  // (html'in scroll-behavior'ı: yumuşak, "Hareketi azalt"ta anında): son satır toast'ın üstüne çıkar. Panel açıkken
  // sayfa kaydırılmaz (toast o sırada ekranın tepesindedir). Toast kapanınca pay geçişle geri çekilir.
  useEffect(() => {
    if (!visible) return;
    const node = toastRef.current;
    if (!node) return;
    const root = document.documentElement;
    const scroller = document.scrollingElement ?? root;
    const heightBefore = scroller.scrollHeight;
    const atBottom = !root.dataset.sheetOpen && window.scrollY + window.innerHeight >= heightBefore - 4;
    const update = () => root.style.setProperty(RESERVE_VAR, `${mobileBottomOffset + node.offsetHeight}px`);
    update();
    root.dataset.toastOpen = "true";
    if (atBottom && scroller.scrollHeight > heightBefore) window.scrollTo({ top: scroller.scrollHeight - window.innerHeight });
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => {
      observer.disconnect();
      delete root.dataset.toastOpen;
      root.style.removeProperty(RESERVE_VAR);
    };
  }, [visible, mobileBottomOffset]);

  // ≥1024 toast sağ alttadır. Sayfa örtülmemesi gereken bir alanı `data-toast-avoid` ile işaretleyebilir (Asistan'ın
  // yazma alanı: gönder düğmesi sağ altta, toast'ın yerinde). Toast varsayılan yerinde o alana binecekse alanın 8 px
  // üstüne çıkar (`--lm-toast-lift`); altında yer varsa yerinde kalır. Pencere yüksekliğinden, yoğunluktan ve yazma
  // alanının satır sayısından bağımsızdır: ölçülür. Yer çizimden önce hesaplanır (açılırken zıplamaz); toast görünürken
  // pencere, toast ya da alan boyu değişirse yeniden hesaplanır. Kapanırken son yer korunur: çıkış animasyonu yerinde
  // biter, sonraki toast yeniden hesaplar. <1024'te kullanılmaz (Asistan'da toast CSS ile yazma alanının üstündedir).
  useLayoutEffect(() => {
    if (!visible) return;
    const node = toastRef.current;
    const wrap = wrapRef.current;
    if (!node || !wrap) return;
    const avoid = document.querySelector<HTMLElement>("[data-toast-avoid]");
    const place = () => {
      const zone = avoid?.isConnected && window.matchMedia(DESKTOP_QUERY).matches ? avoid.getBoundingClientRect() : null;
      // Toast'ın varsayılan yeri (sağ alt) ile alan, aradaki boşluk dahil kesişiyor mu.
      const bottom = window.innerHeight - DESKTOP_EDGE;
      const right = window.innerWidth - DESKTOP_EDGE;
      const top = bottom - node.offsetHeight;
      const left = right - node.offsetWidth;
      const covers =
        zone !== null &&
        zone.height > 0 &&
        zone.left < right &&
        zone.right > left &&
        zone.top - AVOID_GAP < bottom &&
        zone.bottom + AVOID_GAP > top;
      if (zone && covers) wrap.style.setProperty(LIFT_VAR, `${Math.round(window.innerHeight - zone.top + AVOID_GAP)}px`);
      else wrap.style.removeProperty(LIFT_VAR);
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(node);
    if (avoid) observer.observe(avoid);
    window.addEventListener("resize", place);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [visible, toast]);

  // Toast'ın düğmesiyle çıkılırken odak gelinen öğeye döner (hâlâ sayfadaysa); kapanan toast'ta ya da body'de kalmaz.
  const leaveToast = () => {
    const target = returnFocusRef.current;
    returnFocusRef.current = null;
    if (target?.isConnected) target.focus({ preventScroll: true });
  };

  const value = useMemo(() => ({ showToast, dismissToast: closeToast }), [showToast, closeToast]);
  const state = visible ? "open" : "closed";

  return (
    <ToastContext.Provider value={value}>
      {children}
      {portalReady
        ? createPortal(
            <div
              ref={wrapRef}
              className="lm-root lm-toast-wrap"
              style={{ ["--lm-toast-bottom" as string]: `${mobileBottomOffset}px` }}
            >
              {/* Duyuru: her zaman DOM'da duran görünmez canlı bölge (görsel toast gizliyken de güvenilir okunur). */}
              <p className="sr-only" role="status" aria-live="polite">
                {visible && toast ? toastAnnouncement(toast.text, toast.action?.label, toast.action?.kind) : ""}
              </p>
              <div
                ref={toastRef}
                className="lm-toast glass-control lm-glass-live"
                data-state={state}
                onPointerEnter={() => setPaused(true)}
                onPointerLeave={() => setPaused(false)}
                onFocus={(event) => {
                  setPaused(true);
                  const from = event.relatedTarget;
                  if (from instanceof HTMLElement && !event.currentTarget.contains(from)) returnFocusRef.current = from;
                }}
                onBlur={(event) => {
                  if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
                  setPaused(false);
                  returnFocusRef.current = null;
                }}
              >
                {toast ? (
                  <>
                    {/* Hata türünün rengi burada verilir (globals.css data-kind kuralları done/delete/info/calendar içindir). */}
                    <span
                      aria-hidden="true"
                      className={cn("lm-toast-icon", toast.kind === "error" && "bg-lm-rose-soft text-lm-rose-text")}
                      data-kind={toast.kind}
                    >
                      <span className="grid place-items-center lg:hidden">
                        <MobileIcon kind={toast.kind} />
                      </span>
                      <span className="hidden place-items-center lg:grid">
                        <DesktopIcon kind={toast.kind} />
                      </span>
                    </span>
                    <span key={toast.id} className="lm-toast-text">
                      {toast.text}
                    </span>
                    {toast.action ? (
                      <button
                        type="button"
                        className="lm-toast-undo lm-hv"
                        tabIndex={visible ? 0 : -1}
                        onClick={() => {
                          leaveToast();
                          // Önce kapat: geri alma ya da yeniden deneme yeni bir toast gösterirse o görünür kalsın.
                          closeToast();
                          toast.action?.run();
                        }}
                      >
                        {toast.action.label}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="lm-ib lm-toast-close border-0 bg-transparent text-[var(--ink2)]"
                      aria-label="Bildirimi kapat"
                      tabIndex={visible ? 0 : -1}
                      onClick={() => {
                        leaveToast();
                        closeToast();
                      }}
                    >
                      <SolarIcon name="close" size={14} />
                    </button>
                  </>
                ) : null}
              </div>
            </div>,
            document.body,
          )
        : null}
    </ToastContext.Provider>
  );
}
