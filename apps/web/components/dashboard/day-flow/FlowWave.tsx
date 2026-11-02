"use client";

import { useId, type CSSProperties, type ReactNode } from "react";
import { SolarIcon } from "@/components/icons/solar";
import type { AppTask } from "@/lib/features/tasks/types";
import {
  flowProgressIndexes,
  flowStates,
  isTaskInProgress,
  timeRangeLabel,
  type FlowState,
} from "@/components/dashboard/today/today-model";
import styles from "@/components/dashboard/today/today.module.css";
import { cn } from "@/lib/utils";
import { FlowNodeButton, flowCardFrame, flowCardLabel } from "./flow-visuals";

// P3 masaüstü yatay dalga (prototip geometrisi, 1036×560): 5 düğüm yuvası, kartlar sırayla üstte ve altta.
const PATH =
  "M 0 260 C 96 260 108 204 178 204 C 256 204 300 340 378 340 C 456 340 496 204 574 204 C 652 204 690 340 770 340 C 848 340 878 204 932 204 C 976 204 988 260 1036 260";
const FX = [178, 378, 574, 770, 931];
const FY = [204, 340, 204, 340, 204];
const FPROG = [0.17, 0.36, 0.55, 0.74, 0.9];

const cardBox: Record<FlowState, { bg: string; fg: string }> = {
  done: { bg: "rgba(109, 74, 255, 0.14)", fg: "var(--pri-text)" },
  current: { bg: "var(--help-soft)", fg: "var(--help-text)" },
  upcoming: { bg: "var(--track)", fg: "var(--ink2)" },
  target: { bg: "rgba(246, 162, 58, 0.2)", fg: "var(--warn-text)" },
};

const connector: Record<FlowState, { color: string; opacity: number }> = {
  done: { color: "var(--pri-text)", opacity: 0.45 },
  current: { color: "#4E8DF7", opacity: 0.85 },
  upcoming: { color: "var(--ink2)", opacity: 0.35 },
  target: { color: "#F6A23A", opacity: 0.8 },
};

const WAVE_SLOTS = 5;

export type WaveWindow = {
  /** Haritadaki görevler (en fazla 5): son yuva her zaman günün son görevi (hedef). */
  tasks: AppTask[];
  /** Pencereden önce kalan görev sayısı (pencere odak görevinden bir önce başlar). */
  before: number;
  /** Pencereden önce kalanların hepsi tamamlandı mı (değilse aralarında kaçırılan görev var). */
  beforeAllDone: boolean;
  /** Pencere ile hedef arasında kalan görev sayısı (ızgarada listelenir). */
  hiddenBeforeGoal: number;
};

/**
 * Haritaya giren görevler. 5 ya da daha az görevde hepsi. Fazlasında pencere odak görevine (pickFocusTask: şu an süren
 * ya da en yakın gelecek görev) göre kayar: ondan önceki görev, odak, sonraki iki görev ve günün son görevi (hedef).
 * Böylece sıradaki görev haritadan düşmez; odak yoksa son dört görev ve hedef. Bütün görevler alttaki ızgarada.
 */
export function waveWindow(tasks: AppTask[], focusId: string | null): WaveWindow {
  const count = tasks.length;
  if (count <= WAVE_SLOTS) return { tasks, before: 0, beforeAllDone: true, hiddenBeforeGoal: 0 };
  const lead = WAVE_SLOTS - 1;
  const goalIndex = count - 1;
  const focusIndex = focusId === null ? -1 : tasks.findIndex((task) => task.id === focusId);
  const anchor = focusIndex === -1 ? goalIndex : focusIndex;
  const start = Math.max(0, Math.min(anchor - 1, goalIndex - lead));
  return {
    tasks: [...tasks.slice(start, start + lead), tasks[goalIndex]],
    before: start,
    beforeAllDone: tasks.slice(0, start).every((task) => task.status === "done"),
    hiddenBeforeGoal: goalIndex - (start + lead),
  };
}

type FlowWaveProps = {
  /** waveWindow(günün görevleri, odak). */
  wave: WaveWindow;
  /** Odak görevi (pickFocusTask); mavi vurgu. */
  focusId: string | null;
  ready: boolean;
  /** Europe/Istanbul dakikası (useIstanbulNowMinutes); vurgulu görevin "Şu an" / "Sıradaki" etiketi buna göre. */
  nowMinutes: number | null;
  onOpenTask: (task: AppTask) => void;
  onToggleTask: (task: AppTask) => void;
};

export function FlowWave({ wave, focusId, ready, nowMinutes, onOpenTask, onToggleTask }: FlowWaveProps) {
  const id = useId().replace(/:/g, "");
  const visible = wave.tasks;
  const count = visible.length;
  const states = flowStates(visible, focusId);
  const { lastDone, focus } = flowProgressIndexes(visible, focusId);
  const progress = (index: number) => (index < 0 ? 0 : FPROG[index]);
  const doneFraction = ready ? progress(lastDone) : 0;
  const currentFraction = ready ? progress(Math.max(lastDone, focus)) : 0;
  const cx = (index: number) => `${((FX[index] / 1036) * 100).toFixed(3)}%`;

  return (
    // Kendi yatay kaydırması var: Gün Akışı'nın gün değiştiren kaydırması burada başlamaz.
    <div className={styles.flowScroll} data-swipe-ignore="">
      <div className={cn("relative mx-auto h-[560px] min-w-[620px] max-w-[1100px]", styles.flowWave)}>
        <svg
          aria-hidden="true"
          width="100%"
          height="560"
          viewBox="0 0 1036 560"
          preserveAspectRatio="none"
          fill="none"
          className={cn("absolute left-0 top-0 overflow-visible", styles.flowWaveSvg)}
        >
          <defs>
            <linearGradient id={`${id}-done`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#5A31E6" />
              <stop offset="1" stopColor="#8670FF" />
            </linearGradient>
            <mask id={`${id}-mask`} maskUnits="userSpaceOnUse" x={-20} y={-20} width={1076} height={600}>
              <path
                d={PATH}
                pathLength={1}
                stroke="#FFFFFF"
                strokeWidth={12}
                fill="none"
                className={styles.flowPathProgress}
                style={{ strokeDasharray: `${doneFraction} 1` }}
              />
            </mask>
          </defs>
          <path d={PATH} strokeWidth={22} strokeLinecap="round" style={{ stroke: "var(--glass-border)" }} />
          <path d={PATH} strokeWidth={10} strokeLinecap="round" style={{ stroke: "var(--track)" }} />
          <path
            d={PATH}
            pathLength={1}
            stroke="#4E8DF7"
            strokeOpacity={0.6}
            strokeWidth={10}
            strokeLinecap="butt"
            className={styles.flowPathCurrent}
            style={{ strokeDasharray: `${currentFraction} 1` }}
          />
          <path
            d={PATH}
            pathLength={1}
            stroke={`url(#${id}-done)`}
            strokeWidth={10}
            strokeLinecap="butt"
            className={styles.flowPathProgress}
            style={{ strokeDasharray: `${doneFraction} 1` }}
          />
          <path
            d={PATH}
            pathLength={1}
            stroke="#FFFFFF"
            strokeOpacity={0.85}
            strokeWidth={3}
            strokeLinecap="butt"
            mask={`url(#${id}-mask)`}
            className={styles.flowDash}
            style={{ strokeDasharray: "0.012 0.048" }}
          />
        </svg>

        {/* Pencere öncesi görevler: yolun başında (altında) özet. */}
        {wave.before > 0 ? (
          <WaveNote className="left-0" icon={wave.beforeAllDone ? "check-circle" : "clock-circle"}>
            {wave.beforeAllDone ? `+${wave.before} tamamlandı` : `+${wave.before} önceki görev`}
            <span className="sr-only"> (haritanın öncesinde, listede)</span>
          </WaveNote>
        ) : null}

        {/* Bağlayıcı, kart ve düğüm görev sırasıyla: Tab ve ekran okuyucu sırası akışı izler (düğüm z-index ile üstte). */}
        {visible.map((task, index) => {
          const state = states[index];
          const up = index % 2 === 0;
          const isGoal = index === count - 1 && count > 1;
          const done = state === "done";
          const live = state === "current" && nowMinutes !== null && isTaskInProgress(task, nowMinutes);
          const box = cardBox[state];
          const line = connector[state];
          const cardStyle: CSSProperties = {
            left: `clamp(0px, calc(${cx(index)} - var(--flow-card-w) / 2), calc(100% - var(--flow-card-w)))`,
            ...(up ? { bottom: 416 } : { top: 400 }),
            animation: `lmRise 700ms ${120 + index * 60}ms var(--ease-premium) backwards`,
            ...flowCardFrame(state, true),
          };
          return (
            <div key={task.id}>
              <span
                aria-hidden="true"
                className="absolute h-[36px] w-0"
                style={{
                  left: `calc(${cx(index)} - 1px)`,
                  top: up ? 144 : 364,
                  borderLeft: `2px dashed ${line.color}`,
                  opacity: line.opacity,
                }}
              />
              <button
                type="button"
                className="lm-hv absolute box-border w-[var(--flow-card-w)] rounded-[18px] bg-lm-tint p-[12px] text-left text-lm-ink"
                aria-label={`${task.title}, ${flowCardLabel(task, state, isGoal, live)}, ${timeRangeLabel(task, "–")}${done ? ", tamamlandı" : ""}. Ayrıntıları aç`}
                onClick={() => onOpenTask(task)}
                style={cardStyle}
              >
                {/* Başlık önde (üstünde etiket yok). Üstteki kartlar yukarı doğru büyür: başlık 3 satırla sınırlı ki kart
                    haritanın dışına taşmasın. */}
                <span
                  className="line-clamp-3 break-words text-lm-body font-semibold"
                  style={{ textDecoration: done ? "line-through" : "none" }}
                >
                  {task.title}
                </span>
                <span className="mt-[8px] flex items-center gap-[8px]">
                  <span
                    aria-hidden="true"
                    className="grid h-[26px] w-[26px] flex-none place-items-center rounded-[8px]"
                    style={{ background: box.bg, color: box.fg }}
                  >
                    {isGoal ? (
                      <SolarIcon name="star" variant="bold" size={14} />
                    ) : done ? (
                      <SolarIcon name="check" size={16} />
                    ) : (
                      <SolarIcon name="clock-circle" size={14} />
                    )}
                  </span>
                  <span className="flex min-w-0 flex-col text-lm-caption">
                    <span
                      className="truncate font-medium"
                      style={{
                        color:
                          state === "target" ? "var(--warn-text)" : state === "current" ? "var(--help-text)" : "var(--ink2)",
                      }}
                    >
                      {flowCardLabel(task, state, isGoal, live)}
                    </span>
                    <span
                      className="truncate"
                      style={{
                        fontWeight: state === "current" ? 600 : 500,
                        color: state === "current" ? "var(--ink)" : "var(--ink2)",
                      }}
                    >
                      {isGoal && done ? "Gün hedefi tamamlandı" : timeRangeLabel(task, "–")}
                    </span>
                  </span>
                </span>
              </button>
              <FlowNodeButton
                task={task}
                state={state}
                ripple={state === "current" || (state === "target" && index === focus)}
                onToggle={onToggleTask}
                style={{ left: `calc(${cx(index)} - 24px)`, top: FY[index] - 24 }}
              />
              {/* Hedeften önce haritada yer almayan görevler: hedef düğümünün sağ altında özet (DOM'da hedeften sonra). */}
              {isGoal && wave.hiddenBeforeGoal > 0 ? (
                <WaveNote className="right-0" icon="clock-circle">
                  +{wave.hiddenBeforeGoal} görev daha<span className="sr-only"> hedeften önce, listede</span>
                </WaveNote>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Haritanın dışında kalan görevlerin özeti (cam kart içinde iç yüzey; yolun altında, kartlarla çakışmaz). */
function WaveNote({
  className,
  icon,
  children,
}: {
  className: string;
  icon: "check-circle" | "clock-circle";
  children: ReactNode;
}) {
  return (
    <p
      className={cn(
        "glass-tint lm-mut absolute top-[284px] m-0 inline-flex items-center gap-[6px] rounded-full px-[11px] py-[5px] text-lm-caption font-medium",
        className,
      )}
      style={{ animation: "lmRise 700ms 420ms var(--ease-premium) backwards" }}
    >
      <SolarIcon name={icon} size={14} />
      {children}
    </p>
  );
}
