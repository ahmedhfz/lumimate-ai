"use client";

import { Fragment, useId, useLayoutEffect, useRef, useState } from "react";
import type { AppTask } from "@/lib/features/tasks/types";
import {
  flowProgressIndexes,
  flowStates,
  isTaskInProgress,
  timeRangeLabel,
} from "@/components/dashboard/today/today-model";
import styles from "@/components/dashboard/today/today.module.css";
import { FlowNodeButton, flowCardFrame, flowCardLabel, flowLabelColor } from "./flow-visuals";

const CARD_H = 68;
const PITCH = 132;
const NODE_INSET = 30;
// Etiket satırı tahmini (12 px, cümle düzeni; Inter'de ~6,5 px/karakter, bilerek geniş pay: etiket kırpılmasın) ve tam
// saat aralığı ("10:00–12:00").
const LABEL_CHAR_PX = 7.6;
const RANGE_PX = 76;

type FlowSnakeProps = {
  /** Günün bütün görevleri, saat sırasıyla. */
  tasks: AppTask[];
  /** Odak görevi (pickFocusTask); mavi vurgu. */
  focusId: string | null;
  ready: boolean;
  /** Europe/Istanbul dakikası (useIstanbulNowMinutes); vurgulu görevin "Şu an" / "Sıradaki" etiketi buna göre. */
  nowMinutes: number | null;
  onOpenTask: (task: AppTask) => void;
  onToggleTask: (task: AppTask) => void;
};

/**
 * Mobil Gün Akışı (P2): dikey yılan yol. Düğümler iki kenar sütununda sırayla, her kart düğümün karşı tarafında;
 * yol düğümden dikey iner ve yalnız iki kart arasındaki boşlukta yatay geçer. Genişlik kaba göre ölçülür
 * (P2'de 326 px sabit; 320 px ekranda da taşmasın diye).
 */
export function FlowSnake({ tasks, focusId, ready, nowMinutes, onOpenTask, onToggleTask }: FlowSnakeProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  const id = useId().replace(/:/g, "");

  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const update = () => setWidth(box.clientWidth || null);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  const count = tasks.length;
  const height = count ? (count - 1) * PITCH + CARD_H : 0;
  const states = flowStates(tasks, focusId);
  const { lastDone, focus } = flowProgressIndexes(tasks, focusId);
  const fraction = (index: number) => (index < 0 ? 0 : count > 1 ? index / (count - 1) : 1);
  const doneFraction = ready ? fraction(lastDone) : 0;
  const currentFraction = ready ? fraction(Math.max(lastDone, focus)) : 0;

  const W = width ?? 0;
  const cardW = Math.max(0, W - 80);
  // P2 kart genişliği 246 px. Daha dar kartta (≤360 px ekran) bitiş saati düşer ki "Hedef · Sosyal" gibi etiketler
  // kırpılmasın; çok dar kartta (320 px ekran) Hedef / Şu an etiketinden kategori de düşer. Tam aralık ve etiket
  // aria-label'da, ayrıntılar görev detayında kalır. "Sıradaki · Öğrenme" gibi uzun etiketin yanında da (390 px) yalnız
  // başlangıç saati yazılır.
  const compactTime = cardW < 236;
  const compactLabel = cardW < 200;
  const xs = (index: number) => (index % 2 === 0 ? NODE_INSET : W - NODE_INSET);
  const ys = (index: number) => CARD_H / 2 + index * PITCH;
  let d = count ? `M ${xs(0)} ${ys(0)}` : "M 0 0";
  for (let index = 1; index < count; index += 1) {
    d += ` C ${xs(index - 1)} ${ys(index)} ${xs(index)} ${ys(index - 1)} ${xs(index)} ${ys(index)}`;
  }

  return (
    <div ref={boxRef} className="relative w-full" style={{ height }}>
      {width ? (
        <>
          <svg
            aria-hidden="true"
            width={W}
            height={height}
            viewBox={`0 0 ${W} ${height}`}
            fill="none"
            className="absolute left-0 top-0 overflow-visible"
          >
            <defs>
              <linearGradient id={`${id}-done`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#8670FF" />
                <stop offset="1" stopColor="#5A31E6" />
              </linearGradient>
              <mask id={`${id}-mask`} maskUnits="userSpaceOnUse" x={-20} y={-20} width={W + 40} height={height + 40}>
                <path
                  d={d}
                  pathLength={1}
                  stroke="#FFFFFF"
                  strokeWidth={10}
                  fill="none"
                  className={styles.flowPathProgress}
                  style={{ strokeDasharray: `${doneFraction} 1` }}
                />
              </mask>
            </defs>
            <path d={d} strokeWidth={22} strokeLinecap="round" style={{ stroke: "var(--glass-border)" }} />
            <path d={d} strokeWidth={10} strokeLinecap="round" style={{ stroke: "var(--track)" }} />
            <path
              d={d}
              pathLength={1}
              stroke="#4E8DF7"
              strokeOpacity={0.55}
              strokeWidth={10}
              strokeLinecap="butt"
              className={styles.flowPathCurrent}
              style={{ strokeDasharray: `${currentFraction} 1` }}
            />
            <path
              d={d}
              pathLength={1}
              stroke={`url(#${id}-done)`}
              strokeWidth={10}
              strokeLinecap="butt"
              className={styles.flowPathProgress}
              style={{ strokeDasharray: `${doneFraction} 1` }}
            />
            <path
              d={d}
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

          {/* Kart ve düğümü görev sırasıyla: Tab ve ekran okuyucu sırası akışı izler (düğüm z-index ile üstte). */}
          {tasks.map((task, index) => {
            const state = states[index];
            const isGoal = index === count - 1 && count > 1;
            const current = state === "current";
            const done = state === "done";
            const goal = isGoal && !done;
            const live = current && nowMinutes !== null && isTaskInProgress(task, nowMinutes);
            const label = flowCardLabel(task, state, goal, live, compactLabel);
            // 38: kartın yatay iç boşluğu (2 × 14) + etiket ile saat arası (10).
            const startOnly = compactTime || label.length * LABEL_CHAR_PX > cardW - 38 - RANGE_PX;
            return (
              <Fragment key={task.id}>
                <button
                  type="button"
                  className="lm-press absolute box-border flex flex-col items-stretch justify-center gap-[4px] rounded-[16px] bg-lm-tint px-[14px] text-left text-lm-ink"
                  aria-label={`${task.title}, ${flowCardLabel(task, state, goal, live)}, ${timeRangeLabel(task, "–")}${done ? ", tamamlandı" : ""}. Ayrıntıları aç`}
                  onClick={() => onOpenTask(task)}
                  style={{
                    left: index % 2 === 0 ? W - cardW - 6 : 6,
                    top: ys(index) - CARD_H / 2,
                    width: cardW,
                    height: CARD_H,
                    animation: `lmRise 700ms ${80 + index * 60}ms var(--ease-premium) backwards`,
                    ...flowCardFrame(goal ? "target" : state),
                  }}
                >
                  {/* Başlık önde, durum etiketi ve saat altında (başlığın üstünde etiket yok). */}
                  <span
                    className="block truncate text-lm-body font-semibold"
                    style={{ textDecoration: done ? "line-through" : "none" }}
                  >
                    {task.title}
                  </span>
                  <span className="flex items-center gap-[10px] text-lm-caption">
                    <span className="min-w-0 flex-1 truncate font-medium" style={{ color: flowLabelColor[state] }}>
                      {label}
                    </span>
                    <span
                      className="flex-none whitespace-nowrap"
                      style={{ fontWeight: current ? 600 : 500, color: current ? "var(--ink)" : "var(--ink2)" }}
                    >
                      {startOnly ? task.startTime : timeRangeLabel(task, "–")}
                    </span>
                  </span>
                </button>
                <FlowNodeButton
                  task={task}
                  state={state}
                  ripple={current || (state === "target" && index === focus)}
                  onToggle={onToggleTask}
                  style={{ left: xs(index) - 24, top: ys(index) - 24 }}
                />
              </Fragment>
            );
          })}
        </>
      ) : null}
    </div>
  );
}
