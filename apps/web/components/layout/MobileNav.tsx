"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { SolarIcon } from "@/components/icons/solar";
import { useLmReducedMotion } from "@/components/ui/glass";
import { dashboardNavItems } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { GooEngine, svgSafeId, type GooRect, type GooView } from "./gooey-engine";
import { applyGooShapes, GooSvg, placeGooIcon, useGooSvgRefs } from "./GooeySvg";
import { useGooeySync } from "./use-gooey-sync";
import styles from "./shell.module.css";

// Mobil alt nav (<1024): React Bits GooeyNav uyarlaması (prototip P2 "NAV: GOOEY", navLayout/gooRender/navView).
// Pasif sekmede yalnız ikon, aktif sekmede ikon + ad sıvı hapın içinde. Etkin yuva 120 px, diğerleri eşit.
// Çok dar ekranda (sahne < 312 px) adlar sığmaz: yuvalar eşitlenir, hap yalnız ikonu taşır (dokunma hedefi ≥44 px).
// Sahne yüksekliği CSS'ten ölçülür: normalde 52 px, kısa pencerede (yatay telefon) 44 px (shell.module.css).

const MARGIN = 40; // SVG kenar payı (damlalar nav'ın dışına taşabilir)
const GAP = 4;
const ACTIVE_W = 120;
const STAGE_H = 52;
const ICON = 22;
const MIN_SLOT = 44;
const DEFAULT_W = 344; // 390 px telefon: 390 − 2×16 − 2×1 − 2×6
const icons = dashboardNavItems.map((item) => item.icon);

type Geometry = { w: number; h: number; compact: boolean; labelW: number[] };

const iconY = (h: number) => (h - ICON) / 2;

function slotLayout(geo: Geometry, active: number): GooRect[] {
  const n = dashboardNavItems.length;
  const wide = active >= 0 && !geo.compact;
  const wIn = wide ? (geo.w - ACTIVE_W - GAP * (n - 1)) / (n - 1) : (geo.w - GAP * (n - 1)) / n;
  const rects: GooRect[] = [];
  let x = 0;
  for (let i = 0; i < n; i++) {
    const w = wide && i === active ? ACTIVE_W : wIn;
    rects.push({ x, y: 0, w, h: geo.h });
    x += w + GAP;
  }
  return rects;
}

/**
 * Ölçümden (hidrasyondan) önceki yuva: ölçülmüş düzenle aynı geometri, CSS calc ile (etkin yuva 120 px, diğerleri
 * kalan genişliği eşit böler). Yavaş hidrasyonda (ağır sayfa, yavaş telefon) etkin sekme etiketsiz bir daire olarak
 * kalıp sonra hapa "zıplamasın". Çok dar sahnede (< 312 px) CSS eşit yuvalara döner (shell.module.css, kapsayıcı sorgusu).
 */
function preMeasureSlot(i: number, active: number): CSSProperties {
  const index = { ["--lm-nav-i" as string]: i };
  if (active < 0) return { left: `calc((100% + ${GAP}px) * ${i} / 5)`, width: `calc((100% - ${GAP * 4}px) / 5)`, ...index };
  const others = `((100% - ${ACTIVE_W + GAP * 4}px) / 4)`;
  const before = i > active ? i - 1 : i;
  return {
    left: `calc(${others} * ${before} + ${GAP * i + (i > active ? ACTIVE_W : 0)}px)`,
    width: i === active ? `${ACTIVE_W}px` : `calc(${others})`,
    ...index,
  };
}

// SSR/ilk boyama: etkin sekme yerleşmiş hâlde (ölçüm gelince düzeltilir).
function initialIconPositions(active: number) {
  const geo: Geometry = { w: DEFAULT_W, h: STAGE_H, compact: false, labelW: [44, 31, 52, 65, 58] };
  return slotLayout(geo, active).map((r, i) => {
    const cw = ICON + (i === active ? 6 + geo.labelW[i] : 0);
    return { x: r.x + r.w / 2 - cw / 2 + MARGIN, y: iconY(geo.h) + MARGIN };
  });
}

export function MobileNav({ activeIndex }: { activeIndex: number }) {
  const ids = svgSafeId(useId());
  const svgRefs = useGooSvgRefs();
  const stageRef = useRef<HTMLDivElement>(null);
  const labelRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const linkRefs = useRef<(HTMLAnchorElement | null)[]>([]);
  const engineRef = useRef<GooEngine | null>(null);
  const geoRef = useRef<Geometry>({ w: DEFAULT_W, h: STAGE_H, compact: false, labelW: [44, 31, 52, 65, 58] });
  const reduceMotion = useLmReducedMotion();
  const reduceRef = useRef(reduceMotion);
  const [stageSize, setStageSize] = useState({ w: DEFAULT_W, h: STAGE_H });
  const [measured, setMeasured] = useState(false);
  const [initialIcons] = useState(() => initialIconPositions(activeIndex));
  const [initialActive] = useState(activeIndex);
  const select = useGooeySync(engineRef, activeIndex);

  useEffect(() => {
    reduceRef.current = reduceMotion;
  }, [reduceMotion]);

  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    const render = (view: GooView) => {
      const geo = geoRef.current;
      applyGooShapes(svgRefs, view, MARGIN);
      for (let i = 0; i < dashboardNavItems.length; i++) {
        const rect = view.rects[i];
        if (!rect) continue;
        const alpha = geo.compact ? 0 : view.labelAlpha[i] ?? 0;
        const contentW = ICON + alpha * (6 + geo.labelW[i]);
        const left = rect.x + rect.w / 2 - contentW / 2;
        placeGooIcon(svgRefs, i, left + MARGIN, iconY(geo.h) + MARGIN);

        const label = labelRefs.current[i];
        if (label) {
          // Ad, o sekmenin hap kutusuna 6 px yumuşak kenarla maskelenir (küçülen hapın dışına taşmasın).
          const lx = left + ICON + 6;
          const box = view.pillBox[i];
          const m0 = box ? box.x - lx : 0;
          const m3 = box ? Math.max(m0, box.x + box.w - lx) : 0;
          const m1 = Math.min(m0 + 6, m3);
          const m2 = Math.max(m1, m3 - 6);
          const mask = `linear-gradient(90deg, transparent ${m0.toFixed(1)}px, #000 ${m1.toFixed(1)}px, #000 ${m2.toFixed(1)}px, transparent ${m3.toFixed(1)}px)`;
          label.style.transform = `translateX(${lx.toFixed(2)}px)`;
          label.style.opacity = alpha.toFixed(3);
          label.style.webkitMaskImage = mask;
          label.style.maskImage = mask;
        }

        const link = linkRefs.current[i];
        if (link) {
          link.style.left = `${rect.x.toFixed(2)}px`;
          link.style.width = `${rect.w.toFixed(2)}px`;
        }
      }
    };

    const engine = new GooEngine({
      slots: dashboardNavItems.length,
      layout: (target) => slotLayout(geoRef.current, target),
      layoutMs: 460,
      reach: 30,
      dropRef: STAGE_H,
      // Alt bardayız: damlalar yukarı ve yanlara saçılır, aşağı (ekran dışına) değil.
      scatterAngle: () => Math.PI + Math.random() * Math.PI,
      render,
      reducedMotion: () => reduceRef.current,
      canAnimate: () => stage.offsetWidth > 0,
    });
    engineRef.current = engine;

    const measure = () => {
      const w = stage.clientWidth;
      if (w <= 0) return;
      const h = stage.clientHeight || STAGE_H;
      const labelW = dashboardNavItems.map((item, i) => labelRefs.current[i]?.offsetWidth || item.label.length * 7.4);
      const compact = w < ACTIVE_W + GAP * 4 + MIN_SLOT * 4;
      const prev = geoRef.current;
      const changed =
        Math.abs(prev.w - w) > 0.5 ||
        Math.abs(prev.h - h) > 0.5 ||
        prev.compact !== compact ||
        prev.labelW.some((value, i) => Math.abs(value - labelW[i]) > 0.5);
      geoRef.current = { w, h, compact, labelW };
      if (changed) engine.settle(engine.target);
      setStageSize((current) => (current.w === w && current.h === h ? current : { w, h }));
      setMeasured(true);
    };

    engine.settle(initialActive);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    let alive = true;
    document.fonts?.ready.then(() => {
      if (alive) measure();
    });

    return () => {
      alive = false;
      observer.disconnect();
      engine.destroy();
      engineRef.current = null;
    };
    // svgRefs nesnesi her render'da yeni ama içindeki ref'ler kalıcı; motor yalnız bir kez kurulur.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const svgW = stageSize.w + MARGIN * 2;
  const svgH = stageSize.h + MARGIN * 2;

  return (
    <nav
      aria-label="Ana menü"
      data-measured={measured ? "" : undefined}
      className={cn("glass-control lm-glass-chrome lm-root", styles.bottomNav, styles.gooTints)}
    >
      <GooSvg
        ids={ids}
        refs={svgRefs}
        width={svgW}
        height={svgH}
        icons={icons}
        iconScale={ICON / 24}
        initialIcons={initialIcons}
        outColor="var(--ink2)"
        style={{ left: 6 - MARGIN, top: 6 - MARGIN, visibility: measured ? "visible" : "hidden" }}
      />
      <div ref={stageRef} className={styles.navStage}>
        {dashboardNavItems.map((item, i) => (
          <span
            key={`label-${item.key}`}
            ref={(el) => {
              labelRefs.current[i] = el;
            }}
            aria-hidden="true"
            className={styles.navLabel}
          >
            {item.label}
          </span>
        ))}
        {dashboardNavItems.map((item, i) => (
          <Link
            key={item.key}
            ref={(el) => {
              linkRefs.current[i] = el;
            }}
            href={item.href}
            aria-label={item.label}
            aria-current={i === activeIndex ? "page" : undefined}
            className={styles.navLink}
            // Ölçümden önce (SSR) ölçülmüş düzenle aynı yuvalar (ilk etkin sekmeye göre; sabit kalır ki React sonradan
            // motorun yazdığı konumu ezmesin); ölçümden sonra konum ve genişlik her karede yazılır.
            style={preMeasureSlot(i, initialActive)}
            onClick={(event) => select(i, event)}
          >
            {/* Hidrasyon/ölçüm öncesi yedek: etkin sekme ikon + adıyla dolu hap, diğerleri ikon. Ölçümden sonra SVG çizer. */}
            {measured ? null : (
              <span aria-hidden="true" className="grid h-full w-full place-items-center">
                {i === initialActive ? (
                  <span className="flex h-full w-full items-center justify-center gap-[6px] rounded-full bg-[var(--pri)] text-[var(--on-pri)]">
                    <SolarIcon name={item.icon} variant="duotone" size={ICON} />
                    <span className={styles.navPreLabel}>{item.label}</span>
                  </span>
                ) : (
                  <SolarIcon name={item.icon} size={ICON} color="var(--ink2)" />
                )}
              </span>
            )}
          </Link>
        ))}
      </div>
    </nav>
  );
}
