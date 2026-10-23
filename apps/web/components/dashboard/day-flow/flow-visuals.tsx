"use client";

import type { CSSProperties } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { CountUp } from "@/components/dashboard/today/CountUp";
import type { FlowState } from "@/components/dashboard/today/today-model";
import styles from "@/components/dashboard/today/today.module.css";
import type { AppTask } from "@/lib/features/tasks/types";
import { cn } from "@/lib/utils";

// Gün Akışı düğüm ve kart görünümleri (P2/P3 nodeStyle, cards). Durum renkleri iki temada da aynı (prototip).

const nodeStyle: Record<FlowState, { background: string; border: string; color: string; boxShadow: string }> = {
  done: {
    background: "radial-gradient(circle at 32% 28%, #9C88FF 0%, #6D4AFF 55%, #4A2FD0 100%)",
    border: "rgba(255, 255, 255, 0.7)",
    color: "#FFFFFF",
    boxShadow: "0 10px 22px -8px rgba(109, 74, 255, 0.8)",
  },
  current: {
    background: "radial-gradient(circle at 32% 28%, #A8C9FF 0%, #4E8DF7 60%, #2F6BD6 100%)",
    border: "rgba(255, 255, 255, 0.7)",
    color: "#FFFFFF",
    boxShadow: "0 10px 24px -8px rgba(78, 141, 247, 0.9)",
  },
  upcoming: {
    background: "var(--glass-control)",
    border: "var(--glass-border)",
    color: "var(--ink2)",
    boxShadow: "inset 0 1px 0 var(--glass-hi), 0 8px 18px -10px rgba(65, 40, 130, 0.5)",
  },
  target: {
    background: "radial-gradient(circle at 32% 28%, #FFD9A0 0%, #F6A23A 60%, #D9861C 100%)",
    border: "rgba(255, 255, 255, 0.7)",
    color: "#17133A",
    boxShadow: "0 10px 22px -8px rgba(246, 162, 58, 0.9)",
  },
};

function NodeIcon({ state }: { state: FlowState }) {
  if (state === "done") return <SolarIcon name="check" variant="bold" size={20} className="relative" />;
  if (state === "current") return <SolarIcon name="record" variant="bold" size={9} className="relative" />;
  if (state === "target") return <SolarIcon name="star" variant="bold" size={19} className="relative" />;
  return <SolarIcon name="clock-circle" size={18} className="relative" />;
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
  /** Şu anki görevde (ve ilk açık görev hedefse) dalga halkaları. */
  ripple: boolean;
  style: CSSProperties;
  onToggle: (task: AppTask) => void;
}) {
  const done = state === "done";
  const look = nodeStyle[state];

  return (
    <button
      type="button"
      className={styles.flowNode}
      aria-pressed={done}
      aria-label={`${task.title}: ${done ? "tamamlandı, geri al" : "tamamla"}`}
      onClick={() => onToggle(task)}
      style={{
        background: look.background,
        border: `1.5px solid ${look.border}`,
        color: look.color,
        boxShadow: look.boxShadow,
        ...style,
      }}
    >
      {ripple ? (
        <>
          <span
            aria-hidden="true"
            className="absolute inset-[-2px] rounded-full border-2 border-[#4E8DF7]"
            style={{ animation: "lmRipple 2s ease-out infinite" }}
          />
          <span
            aria-hidden="true"
            className="absolute inset-[-2px] rounded-full border-2 border-[#4E8DF7]"
            style={{ animation: "lmRipple 2s 1s ease-out infinite" }}
          />
        </>
      ) : null}
      <span
        aria-hidden="true"
        className="absolute left-[8px] top-[5px] h-[9px] w-[16px] rounded-full bg-[rgba(255,255,255,0.55)]"
        style={{ transform: "rotate(-25deg)" }}
      />
      <NodeIcon state={state} />
    </button>
  );
}

/** Kart çerçevesi ve gölgesi (Şu an mavi, Hedef turuncu). */
export function flowCardFrame(state: FlowState, web = false): CSSProperties {
  if (state === "current") {
    return {
      border: "1.5px solid #4E8DF7",
      boxShadow: web ? "0 14px 30px -14px rgba(78, 141, 247, 0.75)" : "0 12px 26px -12px rgba(78, 141, 247, 0.75)",
    };
  }
  if (state === "target") {
    return {
      border: "1.5px solid #F6A23A",
      boxShadow: web ? "0 14px 30px -14px rgba(246, 162, 58, 0.7)" : "0 12px 26px -12px rgba(246, 162, 58, 0.7)",
    };
  }
  return {
    border: "1px solid var(--glass-border)",
    boxShadow: web ? "0 12px 26px -18px rgba(65, 40, 130, 0.5)" : "0 10px 22px -16px rgba(65, 40, 130, 0.5)",
  };
}

/** Vurgulu (mavi) görevin adı: görev sürüyorsa "Şu an", henüz başlamadıysa ya da süresi geçtiyse "Sıradaki" (Bugün ile aynı). */
export function flowCurrentWord(live: boolean): string {
  return live ? "Şu an" : "Sıradaki";
}

/**
 * Kart etiketi: "Hedef · Sosyal", "Şu an · İş" / "Sıradaki · İş" ya da kategori. live: görev şu an sürüyor
 * (isTaskInProgress). compact (dar kart): "Hedef" / "Şu an" / "Sıradaki" yalnız, kategori düşer ki etiket kırpılmasın
 * (tam etiket kartın aria-label'ında).
 */
export function flowCardLabel(task: AppTask, state: FlowState, isGoal: boolean, live: boolean, compact = false): string {
  if (isGoal) return compact ? "Hedef" : `Hedef · ${task.category}`;
  if (state === "current") return compact ? flowCurrentWord(live) : `${flowCurrentWord(live)} · ${task.category}`;
  return task.category;
}

export const flowLabelColor: Record<FlowState, string> = {
  done: "var(--pri-text)",
  current: "var(--help-text)",
  upcoming: "var(--ink2)",
  target: "var(--warn-text)",
};

/**
 * Lejant ve ilerleme çubuğu (P2/P3 alt şerit). Mavi, haritadaki vurgulu görevin etiketiyle aynı adı alır ("Şu an" ya da
 * "Sıradaki"); diğer açık görevler Bugün'deki gibi "Sonra".
 */
export function FlowLegend({ className, currentLive }: { className?: string; currentLive: boolean }) {
  const items: { label: string; swatch: CSSProperties }[] = [
    { label: "Tamamlandı", swatch: { background: "#6D4AFF" } },
    { label: flowCurrentWord(currentLive), swatch: { background: "#4E8DF7" } },
    { label: "Sonra", swatch: { background: "var(--tint)", border: "1px solid var(--ink2)" } },
    { label: "Hedef", swatch: { background: "#F6A23A" } },
  ];
  return (
    <ul aria-label="Renkler" className={cn("m-0 flex list-none flex-wrap p-0", className)}>
      {items.map((item) => (
        <li key={item.label} className="lm-mut inline-flex items-center gap-[6px] text-[13px] font-medium lg:gap-[7px]">
          <span
            aria-hidden="true"
            className="box-border h-[9px] w-[9px] rounded-[3px] lg:h-[10px] lg:w-[10px] lg:rounded-[4px]"
            style={item.swatch}
          />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

export function FlowProgress({
  percent,
  ready,
  className,
  barClassName = "min-w-[80px]",
}: {
  percent: number;
  /** false iken çubuk ve sayaç 0'da bekler (giriş animasyonu). */
  ready: boolean;
  className?: string;
  /** Çubuğun en küçük genişliği (P2 esnek, P3 120 px). */
  barClassName?: string;
}) {
  return (
    <div className={cn("glass-tint flex items-center gap-[12px] rounded-[16px] px-[14px] py-[10px]", className)}>
      <span className="lm-mut text-[13px] font-medium">İlerleme</span>
      <span
        role="progressbar"
        aria-label="Günün ilerlemesi"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className={cn("block h-[7px] flex-1 overflow-hidden rounded-full bg-lm-track", barClassName)}
      >
        <span
          className="block h-[7px] rounded-full"
          style={{
            width: `${ready ? percent : 0}%`,
            background: "linear-gradient(90deg, #6D4AFF, #4E8DF7)",
            transition: "width 1100ms cubic-bezier(0.22, 1, 0.36, 1)",
          }}
        />
      </span>
      <span aria-hidden="true" className="text-[13px] font-bold text-[var(--pri-text)]">
        %<CountUp value={ready ? percent : 0} duration={1100} />
      </span>
    </div>
  );
}
