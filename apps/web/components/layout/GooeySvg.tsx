"use client";

import { useRef, type CSSProperties, type RefObject } from "react";
import { getSolarIconBody, type SolarIconName } from "@/components/icons/solar";
import type { GooView } from "./gooey-engine";

// Gooey nav'ın SVG katmanı (P2 "NAV: GOOEY" / P3 kenar çubuğu): sıvı haplar + damlalar goo filtresiyle tek
// gövde gibi birleşir; ikonlar iki kez çizilir: hapın dışında Linear (ters goo maskesi), içinde Bold Duotone
// (goo maskesi). Geometri her karede applyGooView ile ref'ler üzerinden yazılır.

const PILL_COUNT = 4;
const DROP_COUNT = 24;
const TINTS = ["var(--goo-t0)", "var(--goo-t1)", "var(--goo-t2)"];

export type GooSvgRefs = {
  rects: RefObject<(SVGRectElement | null)[]>;
  lines: RefObject<(SVGLineElement | null)[]>;
  iconsOut: RefObject<(SVGGElement | null)[]>;
  iconsIn: RefObject<(SVGGElement | null)[]>;
};

export function useGooSvgRefs(): GooSvgRefs {
  return {
    rects: useRef<(SVGRectElement | null)[]>([]),
    lines: useRef<(SVGLineElement | null)[]>([]),
    iconsOut: useRef<(SVGGElement | null)[]>([]),
    iconsIn: useRef<(SVGGElement | null)[]>([]),
  };
}

const fix = (n: number) => n.toFixed(2);

/** Hap ve damla geometrisini SVG'ye yazar (M: SVG kenar payı, sahne koordinatı + M). */
export function applyGooShapes(refs: GooSvgRefs, view: GooView, margin: number) {
  const rects = refs.rects.current;
  for (let i = 0; i < PILL_COUNT; i++) {
    const el = rects[i];
    if (!el) continue;
    const box = view.boxes[i];
    if (box) {
      el.setAttribute("x", fix(box.x + margin));
      el.setAttribute("y", fix(box.y + margin));
      el.setAttribute("width", fix(box.w));
      el.setAttribute("height", fix(box.h));
      el.setAttribute("rx", fix(box.h / 2));
    } else {
      el.setAttribute("width", "0");
      el.setAttribute("height", "0");
    }
  }
  const lines = refs.lines.current;
  for (let i = 0; i < DROP_COUNT; i++) {
    const el = lines[i];
    if (!el) continue;
    const blob = view.blobs[i];
    if (blob) {
      el.setAttribute("x1", fix(blob.x + margin));
      el.setAttribute("y1", fix(blob.y + margin));
      el.setAttribute("x2", fix(blob.x - blob.tx + margin));
      el.setAttribute("y2", fix(blob.y - blob.ty + margin));
      el.setAttribute("stroke-width", fix(blob.r * 2));
      el.style.stroke = TINTS[blob.tint] ?? TINTS[0];
    } else {
      el.setAttribute("stroke-width", "0");
    }
  }
}

/** İkonu (iki katman) sahne koordinatında konumlar. */
export function placeGooIcon(refs: GooSvgRefs, index: number, x: number, y: number) {
  const transform = `translate(${fix(x)} ${fix(y)})`;
  refs.iconsOut.current[index]?.setAttribute("transform", transform);
  refs.iconsIn.current[index]?.setAttribute("transform", transform);
}

type GooSvgProps = {
  ids: string;
  refs: GooSvgRefs;
  width: number;
  height: number;
  icons: readonly SolarIconName[];
  /** İkon ölçeği (24 px gövde → 22 px mobil 0.9167, 20 px kenar çubuğu 0.8333). */
  iconScale: number;
  /** İlk çizim (SSR) için ikon konumları, SVG koordinatında. */
  initialIcons: { x: number; y: number }[];
  /** İlk çizimde (SSR) etkin hap, SVG koordinatında; motor bağlanınca her karede yeniden yazılır. */
  initialPill?: { x: number; y: number; w: number; h: number } | null;
  /** Hapın dışındaki ikon rengi. */
  outColor: string;
  className?: string;
  style?: CSSProperties;
};

export function GooSvg({
  ids,
  refs,
  width,
  height,
  icons,
  iconScale,
  initialIcons,
  initialPill,
  outColor,
  className,
  style,
}: GooSvgProps) {
  const goo = `${ids}-goo`;
  const gooWhite = `${ids}-goow`;
  const gooBlack = `${ids}-gook`;
  const shapes = `${ids}-shapes`;
  const maskIn = `${ids}-mask`;
  const maskOut = `${ids}-maskout`;
  const iconBody = (name: SolarIconName, variant: "linear" | "duotone") => ({
    __html: `<g transform="scale(${iconScale})">${getSolarIconBody(name, variant)}</g>`,
  });

  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={className}
      style={{ position: "absolute", overflow: "visible", pointerEvents: "none", ...style }}
    >
      <defs>
        <filter id={goo} x="-30%" y="-80%" width="160%" height="260%" colorInterpolationFilters="sRGB">
          <feGaussianBlur in="SourceGraphic" stdDeviation="6" result="blur" />
          <feColorMatrix in="blur" mode="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 24 -10" result="goo" />
          <feGaussianBlur in="goo" stdDeviation="4" result="sblur" />
          <feOffset in="sblur" dy="3" result="soff" />
          <feFlood floodColor="#3A1FB8" floodOpacity="0.22" result="scol" />
          <feComposite in="scol" in2="soff" operator="in" result="shadow" />
          <feOffset in="goo" dy="1.6" result="gdown" />
          <feComposite in="goo" in2="gdown" operator="out" result="edge" />
          <feFlood floodColor="#FFFFFF" floodOpacity="0.32" result="wcol" />
          <feComposite in="wcol" in2="edge" operator="in" result="rim" />
          <feMerge>
            <feMergeNode in="shadow" />
            <feMergeNode in="goo" />
            <feMergeNode in="rim" />
          </feMerge>
        </filter>
        <filter id={gooWhite} x="-30%" y="-80%" width="160%" height="260%" colorInterpolationFilters="sRGB">
          <feGaussianBlur in="SourceGraphic" stdDeviation="6" result="blur" />
          <feColorMatrix in="blur" mode="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 24 -10" />
        </filter>
        <filter id={gooBlack} x="-30%" y="-80%" width="160%" height="260%" colorInterpolationFilters="sRGB">
          <feGaussianBlur in="SourceGraphic" stdDeviation="6" result="blur" />
          <feColorMatrix in="blur" mode="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 24 -10" />
        </filter>
        <g id={shapes}>
          {Array.from({ length: PILL_COUNT }, (_, i) => (
            <rect
              key={`p${i}`}
              ref={(el) => {
                refs.rects.current[i] = el;
              }}
              x={i === 0 && initialPill ? fix(initialPill.x) : "0"}
              y={i === 0 && initialPill ? fix(initialPill.y) : "0"}
              width={i === 0 && initialPill ? fix(initialPill.w) : "0"}
              height={i === 0 && initialPill ? fix(initialPill.h) : "0"}
              rx={i === 0 && initialPill ? fix(initialPill.h / 2) : "0"}
              style={{ fill: "var(--pri)" }}
            />
          ))}
          {Array.from({ length: DROP_COUNT }, (_, i) => (
            <line
              key={`d${i}`}
              ref={(el) => {
                refs.lines.current[i] = el;
              }}
              x1="0"
              y1="0"
              x2="0"
              y2="0"
              strokeWidth="0"
              strokeLinecap="round"
              style={{ stroke: TINTS[0] }}
            />
          ))}
        </g>
        <mask id={maskIn} maskUnits="userSpaceOnUse" x="0" y="0" width={width} height={height}>
          <use href={`#${shapes}`} filter={`url(#${gooWhite})`} />
        </mask>
        <mask id={maskOut} maskUnits="userSpaceOnUse" x="0" y="0" width={width} height={height}>
          <rect x="0" y="0" width={width} height={height} fill="#FFFFFF" />
          <use href={`#${shapes}`} filter={`url(#${gooBlack})`} />
        </mask>
      </defs>
      <use href={`#${shapes}`} filter={`url(#${goo})`} />
      {/* Taban: Solar Linear, yalnız hapın dışında (ters goo maskesi). */}
      <g mask={`url(#${maskOut})`} style={{ color: outColor }}>
        {icons.map((name, i) => (
          <g
            key={name}
            ref={(el) => {
              refs.iconsOut.current[i] = el;
            }}
            transform={`translate(${fix(initialIcons[i]?.x ?? 0)} ${fix(initialIcons[i]?.y ?? 0)})`}
            dangerouslySetInnerHTML={iconBody(name, "linear")}
          />
        ))}
      </g>
      {/* Hap içi: Solar Bold Duotone, onPri; goo maskesiyle yalnız sıvının içinde. */}
      <g mask={`url(#${maskIn})`} style={{ color: "var(--on-pri)" }}>
        {icons.map((name, i) => (
          <g
            key={name}
            ref={(el) => {
              refs.iconsIn.current[i] = el;
            }}
            transform={`translate(${fix(initialIcons[i]?.x ?? 0)} ${fix(initialIcons[i]?.y ?? 0)})`}
            dangerouslySetInnerHTML={iconBody(name, "duotone")}
          />
        ))}
      </g>
    </svg>
  );
}
