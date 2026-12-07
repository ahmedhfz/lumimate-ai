"use client";

import { Fragment, useId, useLayoutEffect, useRef, useState } from "react";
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
import { cn } from "@/lib/utils";
import { FlowNodeButton, FlowTube, flowLabelClass, flowLabelTone, flowTubeRuns } from "./flow-visuals";

// Satır: düğüm 48 px, satırın ortasında. Etiket düğmesi düğümün hizasında ortalanır ve iki satırlık başlığa yer açar
// (başlık 2 × 21 + alt satır 16 + 2 = 60 px); en fazla iki satır, tüpün yatay geçişine (düğüm ortasından ~37 px aşağı ve
// yukarı) değmez. Kısa başlıkta içerik ortada kalır, görünüm değişmez.
const ROW_H = 56;
const LABEL_H = 64;
const TOP_PAD = (LABEL_H - ROW_H) / 2;
const PITCH = 116;
// Düğüm içerik kenarına yaslanır (sayfadaki diğer öğelerle aynı hizada); etiket düğümden 10 px sonra başlar.
const NODE_INSET = 24;
const NODE_SLOT = 58;
// Alt satırın tahmini genişliği (12 px Inter'de ~6,4 px/karakter; bilerek geniş pay: etiket kırpılmasın).
const CHAR_PX = 6.8;

type FlowSnakeProps = {
  /** Günün bütün görevleri, saat sırasıyla. */
  tasks: AppTask[];
  /** Görevlerin durumları (flowStates; sayfa seçili günün saatiyle hesaplar), görevlerle aynı sırada. */
  states: FlowState[];
  /** Odak görevi (pickFocusTask); mavi vurgu. */
  focusId: string | null;
  ready: boolean;
  /** Europe/Istanbul dakikası (useIstanbulNowMinutes); vurgulu görevin "Şimdi" / "Sıradaki" etiketi buna göre. */
  nowMinutes: number | null;
  onOpenTask: (task: AppTask) => void;
  onToggleTask: (task: AppTask) => void;
};

/**
 * Mobil Gün Akışı: dikey yılan yol, zeminde serbest (kart yok). Yol içinden sıvı akan cam bir tüptür: art arda
 * tamamlanan düğümlerin arası mor sıvıyla dolu, odak görevine bir önceki düğümden mavi sıvı girer, kalanı boş cam
 * (flowLiquidRuns). Düğümler (cam küreler) iki kenar sütununda sırayla durur; her görevin etiketi düğümünün yanında,
 * ona doğru hizalı düz yazıdır (başlık + saat ve durum). Tüp düğümden dikey iner ve yalnız iki etiket arasındaki
 * boşlukta yatay geçer. Genişlik kaba göre ölçülür (320 px ekranda da taşmasın diye).
 */
export function FlowSnake({ tasks, states, focusId, ready, nowMinutes, onOpenTask, onToggleTask }: FlowSnakeProps) {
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
  const height = count ? (count - 1) * PITCH + LABEL_H : 0;
  const focus = focusId === null ? -1 : tasks.findIndex((task) => task.id === focusId);
  // Yol ilk düğümde başlar (giriş yok): sıvı parçaları düğümlerin yol üzerindeki oranına çevrilir.
  const fraction = (index: number) => (index < 0 ? 0 : count > 1 ? index / (count - 1) : 1);
  const runs = flowTubeRuns(flowLiquidRuns(states, focus), fraction);

  const W = width ?? 0;
  const labelW = Math.max(0, W - NODE_SLOT);
  // Etiketin yazı alanı (düğmenin yatay iç boşluğu 2 × 8 px). Dar alanda (320 px ekran) önce bitiş saati, sonra Hedef /
  // Kaçırıldı / Şimdi / Sıradaki etiketinden kategori düşer ki alt satır kırpılmasın. Tam aralık ve etiket aria-label'da,
  // ayrıntılar görev detayında kalır.
  const textW = labelW - 16;
  const compactLabel = textW < 190;
  const xs = (index: number) => (index % 2 === 0 ? NODE_INSET : W - NODE_INSET);
  const ys = (index: number) => TOP_PAD + ROW_H / 2 + index * PITCH;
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
            <FlowTube d={d} id={id} runs={runs} ready={ready} axis="y" width={W} height={height} />
          </svg>

          {/* Etiket ve düğümü görev sırasıyla: Tab ve ekran okuyucu sırası akışı izler (düğüm z-index ile üstte). */}
          {tasks.map((task, index) => {
            const state = states[index];
            const current = state === "current";
            const done = state === "done";
            // Hedef etiketi yalnız hedef durumunda: tamamlanan ya da kaçırılan son görev kendi durumunu yazar.
            const goal = state === "target";
            const live = current && nowMinutes !== null && isTaskInProgress(task, nowMinutes);
            const label = flowCardLabel(task, state, goal, live, compactLabel);
            const range = timeRangeLabel(task, "–");
            // Alt satır "saat · etiket": sığmıyorsa yalnız başlangıç saati.
            const startOnly = (range.length + 3 + label.length) * CHAR_PX > textW;
            const left = index % 2 === 0;
            return (
              <Fragment key={task.id}>
                <button
                  type="button"
                  className={cn(
                    flowLabelClass,
                    "flex flex-col justify-center gap-[2px] px-[8px]",
                    left ? "items-start text-left" : "items-end text-right",
                  )}
                  aria-label={`${task.title}${recurrenceA11yLabel(task)}, ${flowCardLabel(task, state, goal, live)}, ${range}${done ? ", tamamlandı" : ""}. Ayrıntıları aç`}
                  onClick={() => onOpenTask(task)}
                  style={{
                    left: left ? NODE_SLOT : 0,
                    top: ys(index) - LABEL_H / 2,
                    width: labelW,
                    height: LABEL_H,
                    animation: `lmRise 700ms ${80 + index * 60}ms var(--ease-premium) backwards`,
                  }}
                >
                  {/* Başlık en fazla iki satır (tam ad aria-label'da ve görev detayında). */}
                  <span className="flex max-w-full items-start gap-[4px]">
                    <span
                      className="line-clamp-2 min-w-0 break-words text-lm-body font-semibold"
                      style={{ color: done ? "var(--ink2)" : undefined, textDecoration: done ? "line-through" : "none" }}
                    >
                      {task.title}
                    </span>
                    <RecurrenceMark task={task} size={13} className="mt-[4px]" />
                  </span>
                  <span className="block max-w-full truncate text-lm-caption font-medium text-lm-ink2">
                    <span style={current ? { fontWeight: 600, color: "var(--ink)" } : undefined}>
                      {startOnly ? task.startTime : range}
                    </span>
                    {" · "}
                    <span className={flowLabelTone[state]}>{label}</span>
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
