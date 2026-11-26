"use client";

import { useId, type CSSProperties, type ReactNode } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { RecurrenceMark } from "@/components/tasks/RecurrenceMark";
import { recurrenceA11yLabel } from "@/lib/features/tasks/recurrence";
import type { AppTask } from "@/lib/features/tasks/types";
import {
  flowCardLabel,
  flowLiquidRuns,
  isTaskInProgress,
  timeRangeLabel,
  type FlowState,
} from "@/components/dashboard/today/today-model";
import styles from "@/components/dashboard/today/today.module.css";
import { cn } from "@/lib/utils";
import { FlowNodeButton, FlowTube, flowLabelClass, flowLabelTone, flowTubeRuns } from "./flow-visuals";

// Masaüstü yatay dalga (prototip geometrisi, 1036×560): 5 düğüm yuvası, etiketler sırayla üstte ve altta. Yol, içinden
// sıvı akan cam bir tüptür (FlowTube); düğümler cam küreler. Etiketler kart değil: zeminde ortalı yazı, düğüme ince bir
// çizgiyle bağlı.
const PATH =
  "M 0 260 C 96 260 108 204 178 204 C 256 204 300 340 378 340 C 456 340 496 204 574 204 C 652 204 690 340 770 340 C 848 340 878 204 932 204 C 976 204 988 260 1036 260";
const FX = [178, 378, 574, 770, 931];
const FY = [204, 340, 204, 340, 204];
const FPROG = [0.17, 0.36, 0.55, 0.74, 0.9];
// Etiketler sadeleşince (ikon kutusu yok, başlık en fazla iki satır) üstte ve altta boş kalan pay kırpılır:
// çizim LIFT kadar yukarı alınır, alan 560 yerine STAGE_H yüksekliğindedir. Dalganın biçimi aynıdır.
const LIFT = 24;
const STAGE_H = 488;

// Bağlantı çizgisi: ince ve sakin; yalnız odak ve hedef kendi renginde (kaçırılanın durumu etiket ve düğümde).
const connector: Record<FlowState, { color: string; opacity: number }> = {
  done: { color: "var(--ink)", opacity: 0.16 },
  missed: { color: "var(--ink)", opacity: 0.16 },
  current: { color: "var(--help)", opacity: 0.7 },
  upcoming: { color: "var(--ink)", opacity: 0.16 },
  target: { color: "var(--warn)", opacity: 0.7 },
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
  /** Haritadaki görevlerin durumları (flowStates(wave.tasks, …); sayfa seçili günün saatiyle hesaplar). */
  states: FlowState[];
  /** Odak görevi (pickFocusTask); mavi vurgu. */
  focusId: string | null;
  ready: boolean;
  /** Europe/Istanbul dakikası (useIstanbulNowMinutes); vurgulu görevin "Şimdi" / "Sıradaki" etiketi buna göre. */
  nowMinutes: number | null;
  onOpenTask: (task: AppTask) => void;
  onToggleTask: (task: AppTask) => void;
};

export function FlowWave({ wave, states, focusId, ready, nowMinutes, onOpenTask, onToggleTask }: FlowWaveProps) {
  const id = useId().replace(/:/g, "");
  const visible = wave.tasks;
  const count = visible.length;
  const focus = focusId === null ? -1 : visible.findIndex((task) => task.id === focusId);
  // Yol ilk düğümden önce başlar (giriş): giriş, ilk düğüm ve haritanın öncesindeki görevler tamamlandıysa mor.
  const progress = (index: number) => (index < 0 ? 0 : FPROG[index]);
  const runs = flowTubeRuns(flowLiquidRuns(states, focus, { leadIn: true, earlierDone: wave.beforeAllDone }), progress);
  const cx = (index: number) => `${((FX[index] / 1036) * 100).toFixed(3)}%`;

  return (
    // Kendi yatay kaydırması var: Gün Akışı'nın gün değiştiren kaydırması burada başlamaz.
    <div className={styles.flowScroll} data-swipe-ignore="">
      <div className={cn("relative mx-auto min-w-[620px] max-w-[1100px]", styles.flowWave)} style={{ height: STAGE_H }}>
        <svg
          aria-hidden="true"
          width="100%"
          height="560"
          viewBox="0 0 1036 560"
          preserveAspectRatio="none"
          fill="none"
          className={cn("absolute left-0 overflow-visible", styles.flowWaveSvg)}
          style={{ top: -LIFT }}
        >
          <FlowTube d={PATH} id={id} runs={runs} ready={ready} axis="x" width={1036} height={560} />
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
          const line = connector[state];
          const cardStyle: CSSProperties = {
            left: `clamp(0px, calc(${cx(index)} - var(--flow-card-w) / 2), calc(100% - var(--flow-card-w)))`,
            ...(up ? { bottom: STAGE_H - (144 - LIFT) } : { top: 400 - LIFT }),
            animation: `lmRise 700ms ${120 + index * 60}ms var(--ease-premium) backwards`,
          };
          return (
            <div key={task.id}>
              <span
                aria-hidden="true"
                className="absolute h-[28px] w-0"
                style={{
                  left: `calc(${cx(index)} - 0.5px)`,
                  top: (up ? 148 : 368) - LIFT,
                  borderLeft: `1px solid ${line.color}`,
                  opacity: line.opacity,
                }}
              />
              <button
                type="button"
                className={cn(flowLabelClass, "w-[var(--flow-card-w)] px-[10px] py-[8px] text-center")}
                aria-label={`${task.title}${recurrenceA11yLabel(task)}, ${flowCardLabel(task, state, isGoal, live)}, ${timeRangeLabel(task, "–")}${done ? ", tamamlandı" : ""}. Ayrıntıları aç`}
                onClick={() => onOpenTask(task)}
                style={cardStyle}
              >
                {/* Başlık önde, altında durum etiketi ve saat; durumu düğüm zaten gösterir. Üstteki etiketler yukarı
                    doğru büyür: başlık 2 satırla sınırlı ki haritanın dışına taşmasın (tam ad aria-label'da ve alttaki
                    listede). */}
                <span
                  className="line-clamp-2 break-words text-lm-body font-semibold"
                  style={{ color: done ? "var(--ink2)" : undefined, textDecoration: done ? "line-through" : "none" }}
                >
                  {task.title}
                  <RecurrenceMark task={task} size={13} className="ml-[4px] inline-block align-[-2px]" />
                </span>
                <span className="mt-[4px] flex min-w-0 flex-col text-lm-caption">
                  <span className={cn("truncate font-medium", flowLabelTone[state])}>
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
              </button>
              <FlowNodeButton
                task={task}
                state={state}
                ripple={state === "current" || (state === "target" && index === focus)}
                onToggle={onToggleTask}
                style={{ left: `calc(${cx(index)} - 24px)`, top: FY[index] - 24 - LIFT }}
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

/** Haritanın dışında kalan görevlerin özeti (durum etiketi; yolun altında, kartlarla çakışmaz). */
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
        "glass-tint lm-mut absolute m-0 inline-flex items-center gap-[6px] rounded-full px-[11px] py-[5px] text-lm-caption font-medium",
        className,
      )}
      style={{ top: 284 - LIFT, animation: "lmRise 700ms 420ms var(--ease-premium) backwards" }}
    >
      <SolarIcon name={icon} size={14} />
      {children}
    </p>
  );
}
