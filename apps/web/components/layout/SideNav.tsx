"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { useLmReducedMotion } from "@/components/ui/glass";
import { dashboardNavItems } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { GooEngine, svgSafeId, type GooRect, type GooView } from "./gooey-engine";
import { applyGooShapes, GooSvg, placeGooIcon, useGooSvgRefs } from "./GooeySvg";
import { useGooeySync } from "./use-gooey-sync";
import styles from "./shell.module.css";

// Kenar çubuğu gezinmesi (≥1024): P2 gooey motorunun P3 uyarlaması. Satır geometrisi DOM'dan ölçülür
// (navMeasure); hap kaymaz, kütle damlalarla yeni satıra akar, damlalar yanlara saçılır. Etiketler hep görünür,
// hap geldikçe beyaza (onPri) döner. Fareyle üzerine gelinen satırda hafif tint hap (yalnız ince işaretçi).

const MARGIN = 32;
const ICON = 20;
const ROW_H = 48;
const ROW_GAP = 4;

type Geometry = { w: number; h: number; rects: GooRect[]; icons: { x: number; y: number }[] };

// Ölçüm gelene kadar tahmini geometri (P3 navGeoDefault; 225 px iç genişlik).
function defaultGeometry(): Geometry {
  const rects: GooRect[] = [];
  const icons: { x: number; y: number }[] = [];
  for (let i = 0; i < dashboardNavItems.length; i++) {
    rects.push({ x: 0, y: i * (ROW_H + ROW_GAP), w: 225, h: ROW_H });
    icons.push({ x: 14, y: i * (ROW_H + ROW_GAP) + (ROW_H - ICON) / 2 });
  }
  return { w: 225, h: dashboardNavItems.length * (ROW_H + ROW_GAP) - ROW_GAP, rects, icons };
}

const icons = dashboardNavItems.map((item) => item.icon);

function canHover() {
  return window.matchMedia("(hover: hover) and (pointer: fine)").matches;
}

export function SideNav({ activeIndex }: { activeIndex: number }) {
  const ids = svgSafeId(useId());
  const svgRefs = useGooSvgRefs();
  const navRef = useRef<HTMLElement>(null);
  const hoverRef = useRef<HTMLSpanElement>(null);
  const rowRefs = useRef<(HTMLAnchorElement | null)[]>([]);
  const labelRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const engineRef = useRef<GooEngine | null>(null);
  const geoRef = useRef<Geometry>(defaultGeometry());
  const reduceMotion = useLmReducedMotion();
  const reduceRef = useRef(reduceMotion);
  const [size, setSize] = useState(() => {
    const geo = defaultGeometry();
    return { w: geo.w, h: geo.h };
  });
  const [initialIcons] = useState(() => defaultGeometry().icons.map((p) => ({ x: p.x + MARGIN, y: p.y + MARGIN })));
  const [initialActive] = useState(activeIndex);
  const [initialPill] = useState(() => {
    const rect = defaultGeometry().rects[activeIndex];
    return rect ? { x: rect.x + MARGIN, y: rect.y + MARGIN, w: rect.w, h: rect.h } : null;
  });
  const select = useGooeySync(engineRef, activeIndex);

  useEffect(() => {
    reduceRef.current = reduceMotion;
  }, [reduceMotion]);

  useLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav) return;

    const render = (view: GooView) => {
      applyGooShapes(svgRefs, view, MARGIN);
      const geo = geoRef.current;
      for (let i = 0; i < dashboardNavItems.length; i++) {
        const icon = geo.icons[i];
        if (icon) placeGooIcon(svgRefs, i, icon.x + MARGIN, icon.y + MARGIN);
        const label = labelRefs.current[i];
        if (label) {
          const pc = Math.round((view.fill[i] ?? 0) * 100);
          label.style.color =
            pc >= 100 ? "var(--on-pri)" : pc <= 0 ? "var(--ink)" : `color-mix(in srgb, var(--on-pri) ${pc}%, var(--ink))`;
        }
      }
      const hover = hoverRef.current;
      if (hover) {
        const hv = view.hover;
        hover.style.transform = `translate(${hv.x.toFixed(2)}px, ${hv.y.toFixed(2)}px)`;
        hover.style.width = `${hv.w.toFixed(2)}px`;
        hover.style.height = `${hv.h.toFixed(2)}px`;
        hover.style.borderRadius = `${(hv.h / 2).toFixed(2)}px`;
        hover.style.opacity = hv.a.toFixed(3);
      }
    };

    const engine = new GooEngine({
      slots: dashboardNavItems.length,
      layout: () => geoRef.current.rects,
      layoutMs: 0,
      reach: 24,
      dropRef: ROW_H,
      // Dikey kenar çubuğu: damla yolları x ekseninde yanlara taşar.
      scatterAngle: () => (Math.random() < 0.5 ? 0 : Math.PI) + (Math.random() - 0.5) * (Math.PI / 2),
      render,
      reducedMotion: () => reduceRef.current,
      canAnimate: () => nav.offsetWidth > 0,
    });
    engineRef.current = engine;

    const measure = () => {
      const rows = rowRefs.current;
      if (rows.length !== dashboardNavItems.length || !rows[0]?.offsetWidth) return;
      const rects: GooRect[] = [];
      const iconPositions: { x: number; y: number }[] = [];
      rows.forEach((row) => {
        if (!row) return;
        const icon = row.firstElementChild as HTMLElement | null;
        rects.push({ x: row.offsetLeft, y: row.offsetTop, w: row.offsetWidth, h: row.offsetHeight });
        iconPositions.push({
          x: row.offsetLeft + (icon ? icon.offsetLeft : 14),
          y: row.offsetTop + (icon ? icon.offsetTop : (row.offsetHeight - ICON) / 2),
        });
      });
      const next: Geometry = { w: nav.clientWidth, h: nav.clientHeight, rects, icons: iconPositions };
      if (JSON.stringify(next) === JSON.stringify(geoRef.current)) return;
      geoRef.current = next;
      engine.settle(engine.target);
      setSize({ w: next.w, h: next.h });
    };

    engine.settle(initialActive);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(nav);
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
    // svgRefs içindeki ref'ler kalıcı; motor yalnız bir kez kurulur.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const svgW = size.w + MARGIN * 2;
  const svgH = size.h + MARGIN * 2;

  return (
    <nav
      ref={navRef}
      aria-label="Ana gezinme"
      className={cn("relative", styles.gooTints)}
      onPointerLeave={() => engineRef.current?.hover(-1)}
    >
      <span ref={hoverRef} aria-hidden="true" className={styles.hoverPill} />
      <GooSvg
        ids={ids}
        refs={svgRefs}
        width={svgW}
        height={svgH}
        icons={icons}
        iconScale={ICON / 24}
        initialIcons={initialIcons}
        initialPill={initialPill}
        outColor="var(--ink2)"
        style={{ left: -MARGIN, top: -MARGIN }}
      />
      <div className="flex flex-col" style={{ gap: ROW_GAP }}>
        {dashboardNavItems.map((item, i) => {
          const active = i === activeIndex;
          return (
            <Link
              key={item.key}
              ref={(el) => {
                rowRefs.current[i] = el;
              }}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={styles.navRow}
              style={{ fontWeight: active ? 650 : 550 }}
              onClick={(event) => select(i, event)}
              onPointerMove={(event) => {
                if (event.pointerType === "mouse" && canHover()) engineRef.current?.hover(i);
              }}
            >
              <span aria-hidden="true" className={styles.navRowIcon} />
              <span
                ref={(el) => {
                  labelRefs.current[i] = el;
                }}
                className={styles.navRowLabel}
                // İlk boyama: etkin satır beyaz; sonra renk hapın dolma oranıyla her karede yazılır.
                style={{ color: i === initialActive ? "var(--on-pri)" : "var(--ink)" }}
              >
                {item.label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
