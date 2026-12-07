"use client";

import type { CSSProperties } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { CountUp } from "@/components/dashboard/today/CountUp";
import { flowLegendItems, type FlowRun, type FlowState } from "@/components/dashboard/today/today-model";
import styles from "@/components/dashboard/today/today.module.css";
import { LiquidTube, type LiquidTone } from "@/components/ui/glass";
import type { AppTask } from "@/lib/features/tasks/types";
import { cn } from "@/lib/utils";

// Gün Akışı'nın imza görseli "akan tüp": yol, içinden sıvı akan cam bir tüp; düğümler tüpün üstündeki cam kürelerdir.
// Kürenin içindeki sıvı görevin durumunu söyler: tamamlanan dolu (mor), odaktaki yarı dolu ve dalgalı (mavi), sonraki
// boş cam, kaçırılan boş cam + ince amber kenar ve "history" ikonu (Bugün'deki "Kaçırılanlar" hapının tonu ve ikonu),
// günün hedefi amber cam (odaktaysa amber sıvı). Durum renkleri iki temada aynı.

const nodeLiquid: Record<FlowState, { tone: LiquidTone; level: number }> = {
  done: { tone: "pri", level: 100 },
  missed: { tone: "soft", level: 0 },
  current: { tone: "help", level: 56 },
  upcoming: { tone: "soft", level: 0 },
  target: { tone: "warn", level: 0 },
};

const WAVE_PATH = "M0 6 Q 16 0 32 6 T 64 6 T 96 6 T 128 6 V 12 H 0 Z";

/** Cam küre: gövde, sıvı ve parlama (yalnız süs). active: odaktaki görev; hedef düğümü de yarıya kadar dolar. */
function FlowSphere({ state, active = false, className }: { state: FlowState; active?: boolean; className?: string }) {
  const liquid = nodeLiquid[state];
  const level = state === "target" && active ? 56 : liquid.level;
  const wavy = level > 0 && level < 100;
  return (
    <span aria-hidden="true" className={cn("lm-vessel", styles.flowNodeGlass, className)} data-state={state}>
      <span className={cn("lm-liquid", styles.flowNodeLiquid)} data-tone={liquid.tone} style={{ height: `${level}%` }}>
        {wavy ? (
          <svg className="lm-tube-wave" viewBox="0 0 128 12" width="128" height="12">
            <path d={WAVE_PATH} />
          </svg>
        ) : null}
      </span>
      <span className={styles.flowNodeShine} />
    </span>
  );
}

/** Yol üstündeki düğüm: dokununca görevi tamamlar / geri alır (aria-pressed). */
export function FlowNodeButton({
  task,
  state,
  ripple,
  style,
  onToggle,
}: {
  task: AppTask;
  state: FlowState;
  /** Odaktaki görevde (ve ilk açık görev hedefse) sıvı dalgalanır, çevresinde halka yayılır. */
  ripple: boolean;
  style: CSSProperties;
  onToggle: (task: AppTask) => void;
}) {
  const done = state === "done";

  return (
    <button
      type="button"
      className={styles.flowNode}
      data-state={state}
      aria-pressed={done}
      aria-label={`${task.title}: ${done ? "tamamlandı, geri al" : state === "missed" ? "kaçırıldı, tamamla" : "tamamla"}`}
      onClick={() => onToggle(task)}
      style={style}
    >
      {ripple ? (
        <>
          <span aria-hidden="true" className={styles.flowRipple} />
          <span aria-hidden="true" className={cn(styles.flowRipple, styles.flowRippleLate)} />
        </>
      ) : null}
      <FlowSphere state={state} active={ripple} />
      {done ? <SolarIcon name="check" variant="bold" size={20} className="relative" /> : null}
      {state === "missed" ? <SolarIcon name="history" size={18} className="relative" /> : null}
      {state === "target" ? <SolarIcon name="star" variant="bold" size={18} className="relative" /> : null}
    </button>
  );
}

/** Etiket düğmesinin ortak sınıfı: kart değil, zeminde duran yazı; üstüne gelince hafif bir yüzey. */
export const flowLabelClass =
  "lm-press absolute box-border rounded-[12px] text-lm-ink transition-colors duration-200 hover:bg-[var(--tint)]";

/**
 * Etiket rengi (sınıf): yalnız vurgulu (Şimdi / Sıradaki), Kaçırıldı ve Hedef renkli; tamamlanan ve sonraki görevler
 * sakin. Kaçırılan, Bugün'deki "Kaçırılanlar" hapının amber mürekkebini alır (kırmızı değil). Etiketler sayfa zemininde
 * (aurora) durduğu için renkli olanlar bir adım koyu mürekkep alır (today.module.css).
 */
export const flowLabelTone: Record<FlowState, string> = {
  done: "text-lm-ink2",
  missed: styles.warnInk,
  current: styles.helpInk,
  upcoming: "text-lm-ink2",
  target: styles.warnInk,
};

/**
 * Lejant (haritanın altında, zeminde): düğümlerin küçük karşılıkları. Mavi, haritadaki vurgulu görevin etiketiyle aynı
 * adı alır ("Şimdi" ya da "Sıradaki"); diğer açık görevler Bugün'deki gibi "Sonra". "Kaçırıldı" yalnız haritada
 * kaçırılan düğüm varken (hasMissed) yer alır. balanced (telefon): dört öğe tek satıra sığar; beş öğe sığmadığında
 * "Hedef" tek başına alt satıra düşmesin diye öğeler içeriğe göre genişleyen üç sütunda hizalı iki satır olur (3 + 2).
 */
export function FlowLegend({
  className,
  currentLive,
  hasMissed = false,
  balanced = false,
}: {
  className?: string;
  currentLive: boolean;
  hasMissed?: boolean;
  balanced?: boolean;
}) {
  const items = flowLegendItems(currentLive, hasMissed);
  const grid = balanced && items.length > 4;
  return (
    <ul
      aria-label="Renkler"
      className={cn("m-0 list-none p-0", grid ? "grid grid-cols-[repeat(3,auto)] justify-start" : "flex flex-wrap", className)}
    >
      {items.map((item) => (
        <li key={item.label} className="lm-mut inline-flex items-center gap-[7px] text-lm-footnote font-medium">
          <span className={styles.flowKey}>
            <FlowSphere state={item.state} />
          </span>
          {item.label}
        </li>
      ))}
    </ul>
  );
}

/** Günün ilerlemesi: içinde sıvı akan yatay cam tüp (yolun küçük, düz hâli). Solunda "2/8 görev", sağında yüzde. */
export function FlowProgress({
  done,
  total,
  percent,
  ready,
  className,
  barClassName = "min-w-[80px]",
}: {
  done: number;
  total: number;
  percent: number;
  /** false iken tüp ve sayaç 0'da bekler (giriş animasyonu). */
  ready: boolean;
  className?: string;
  /** Tüpün en küçük genişliği (telefonda esnek, ≥768'de 120 px). */
  barClassName?: string;
}) {
  return (
    <div className={cn("flex items-center gap-[12px]", className)}>
      <span className="lm-mut flex-none text-lm-footnote font-medium">
        {done}/{total} görev
      </span>
      <span
        role="progressbar"
        aria-label="Günün ilerlemesi"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={`${total} görevden ${done} tamamlandı`}
        className={cn("block flex-1", barClassName)}
      >
        <LiquidTube value={ready ? percent : 0} tone="pri" orientation="horizontal" shine className="h-[14px] w-full" />
      </span>
      <span aria-hidden="true" className="flex-none text-lm-footnote font-semibold text-[var(--pri-text)]">
        %<CountUp value={ready ? percent : 0} duration={1100} />
      </span>
    </div>
  );
}

/** Sıvı parçası yol üzerinde (0–1 oranıyla); FlowSnake/FlowWave düğüm sıra numaralarını (flowLiquidRuns) çevirir. */
export type FlowTubeRun = { key: string; from: number; to: number; tone: FlowRun["tone"] };

/** flowLiquidRuns → yol oranları (position: düğüm sıra numarası, -1 giriş → yol üzerindeki oran). */
export function flowTubeRuns(runs: FlowRun[], position: (index: number) => number): FlowTubeRun[] {
  return runs
    .map((run) => ({ key: `${run.tone}-${run.from}`, from: position(run.from), to: position(run.to), tone: run.tone }))
    .filter((run) => run.to > run.from);
}

// Tüpün çizimi (FlowSnake ve FlowWave ortak). Katmanlar alttan üste: cam gövde, ince kenar ve camın parlama çizgisi;
// odak görevine giren sıvı (mavi) ve art arda tamamlanan düğümlerin arası (mor); sıvının üstünde soluk bir parlama ve
// akan kabarcıklar. Sıvı parçalıdır: tamamlanmamış düğümün (kaçırılan, sonraki) üstünden geçmez.
type FlowTubeProps = {
  /** SVG yol verisi (bileşenin kendi viewBox'ında). */
  d: string;
  /** <defs> kimlik öneki (useId). */
  id: string;
  /** Sıvı parçaları (yol oranıyla). */
  runs: FlowTubeRun[];
  /** false iken parçalar boş başlar (giriş animasyonu: hazır olunca başından doğru dolar). */
  ready: boolean;
  /** Yolun ana yönü: dikey yılan için "y", yatay dalga için "x" (mor sıvının gradyanı ve parlamanın yanı buna göre). */
  axis: "x" | "y";
  /** Maske alanı (viewBox ölçüsünde). */
  width: number;
  height: number;
};

/** Parçanın çizgi deseni: yolun `from` noktasından başlayan `ready` iken tam boy, değilse sıfır boy tek çizgi. */
function runDash(run: FlowTubeRun, ready: boolean) {
  return { strokeDasharray: `${ready ? run.to - run.from : 0} 1`, strokeDashoffset: -run.from };
}

export function FlowTube({ d, id, runs, ready, axis, width, height }: FlowTubeProps) {
  const area = { maskUnits: "userSpaceOnUse" as const, x: -24, y: -24, width: width + 48, height: height + 48 };
  // Mavi altta, mor üstte (düğümde birleşen uçlar kürenin altında kalır).
  const ordered = [...runs.filter((run) => run.tone === "current"), ...runs.filter((run) => run.tone === "done")];
  // Parlamanın kayması: yatay dalgada tam yukarı, dikey yılanda sol yukarı (amount: eksen başına px).
  const shift = (amount: number) =>
    axis === "x" ? `translate(0 ${-amount * 1.4})` : `translate(${-amount} ${-amount})`;
  return (
    <>
      <defs>
        <linearGradient id={`${id}-done`} x1="0" y1="0" x2={axis === "x" ? 1 : 0} y2={axis === "y" ? 1 : 0}>
          <stop offset="0" stopColor="#8670FF" />
          <stop offset="1" stopColor="#5A31E6" />
        </linearGradient>
        {/* Cam gövdenin içi: parlama çizgisi tüpün dışına taşmaz. */}
        <mask id={`${id}-body`} {...area}>
          <path d={d} stroke="#FFFFFF" strokeWidth={16} strokeLinecap="round" fill="none" />
        </mask>
        {/* Kenar halkası: gövdenin dışında kalan 1 px. */}
        <mask id={`${id}-rim`} {...area}>
          <path d={d} stroke="#FFFFFF" strokeWidth={20} strokeLinecap="round" fill="none" />
          <path d={d} stroke="#000000" strokeWidth={18} strokeLinecap="round" fill="none" />
        </mask>
        {/* Sıvının olduğu kısım: kabarcıklar yalnız orada görünür. */}
        <mask id={`${id}-liquid`} {...area}>
          {runs.map((run) => (
            <path
              key={run.key}
              d={d}
              pathLength={1}
              stroke="#FFFFFF"
              strokeWidth={12}
              fill="none"
              className={styles.flowPathCurrent}
              style={runDash(run, ready)}
            />
          ))}
        </mask>
      </defs>
      <path d={d} strokeWidth={18} strokeLinecap="round" className={styles.flowTubeGlass} />
      <path d={d} strokeWidth={20} strokeLinecap="round" mask={`url(#${id}-rim)`} className={styles.flowTubeEdge} />
      {/* Parlama: yol ışığın geldiği yöne kaydırılıp maskelenince o kenarda ince bir çizgi kalır. Yatay dalgada ışık
          tam üstten (çapraz inişlerde çizgi tüpün ortasına düşmesin), dikey yılanda sol üstten. Boş camda belirgin
          (sıvının altında kalır); sıvının üstünde ayrıca daha soluk ve ince bir parlama var. */}
      <g mask={`url(#${id}-body)`}>
        <path d={d} strokeWidth={2} strokeLinecap="round" transform={shift(4)} className={styles.flowTubeShine} />
      </g>
      {/* Sıvı: uçları yuvarlak. Boy 0 iken (hazır değil) yuvarlak uç tek nokta çizmesin diye parça gizlenir. Parça
          yolun kendi noktasından başlar (dashoffset) ve hazır olunca oradan ileri doğru dolar. */}
      {ordered.map((run) => (
        <g key={run.key} style={{ opacity: ready ? 1 : 0, transition: "opacity 300ms ease" }}>
          <path
            d={d}
            pathLength={1}
            stroke={run.tone === "done" ? `url(#${id}-done)` : "#4E8DF7"}
            strokeWidth={12}
            strokeLinecap="round"
            className={run.tone === "done" ? styles.flowPathProgress : styles.flowPathCurrent}
            style={runDash(run, ready)}
          />
        </g>
      ))}
      <path
        d={d}
        stroke="#FFFFFF"
        strokeOpacity={0.8}
        strokeWidth={3}
        strokeLinecap="round"
        mask={`url(#${id}-liquid)`}
        className={styles.flowDash}
      />
      <g mask={`url(#${id}-liquid)`}>
        <path d={d} stroke="#FFFFFF" strokeOpacity={0.4} strokeWidth={1.5} strokeLinecap="round" transform={shift(2.6)} />
      </g>
    </>
  );
}

/** Boş gün: içi boş kısa bir cam tüp ve ortasında boş bir küre (ilk durak bekliyor). */
export function FlowEmptyTube({ id }: { id: string }) {
  const d = "M -12 54 C 44 54 62 26 104 26 C 142 26 150 40 179 40 C 208 40 216 54 254 54 C 296 54 314 26 370 26";
  return (
    <span aria-hidden="true" className={cn("relative mx-auto block h-[80px] w-full max-w-[420px]", styles.flowWaveSvg)}>
      <svg width="100%" height="80" viewBox="0 0 358 80" preserveAspectRatio="none" fill="none" className="absolute inset-0">
        <FlowTube d={d} id={id} runs={[]} ready={false} axis="x" width={358} height={80} />
      </svg>
      <span className="absolute left-1/2 top-[16px] -ml-[24px] block h-[48px] w-[48px]">
        <FlowSphere state="upcoming" />
      </span>
    </span>
  );
}
