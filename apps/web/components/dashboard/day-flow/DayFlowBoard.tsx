"use client";

import { MotionConfig, motion } from "motion/react";
import { Check, Clock3, MoreHorizontal, Pencil, Plus, Star } from "lucide-react";
import Link from "next/link";
import type { AppTask } from "@/lib/features/tasks/types";
import { formatDateLabel } from "@/lib/features/date/formatting";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/Button";

type DayFlowBoardProps = {
  dateKey: string;
  tasks: AppTask[];
  loading: boolean;
  onCreateTask: () => void;
  onEditTask: (task: AppTask) => void;
  onToggleTask: (task: AppTask) => void | Promise<unknown>;
};

type FlowState = "completed" | "current" | "upcoming" | "target";

type FlowPoint = {
  task: AppTask;
  state: FlowState;
  position: (typeof flowPositions)[number];
};

const flowPath =
  "M 0 260 C 96 260 108 204 178 204 C 256 204 300 340 378 340 C 456 340 496 204 574 204 C 652 204 690 340 770 340 C 848 340 878 204 932 204 C 976 204 988 260 1036 260";

const flowPositions = [
  { nodeLeft: 156, nodeTop: 182, cardLeft: 96, cardTop: 0, connectorLeft: 178, connectorTop: 108, connectorHeight: 78 },
  { nodeLeft: 356, nodeTop: 318, cardLeft: 292, cardTop: 392, connectorLeft: 378, connectorTop: 356, connectorHeight: 36 },
  { nodeLeft: 552, nodeTop: 182, cardLeft: 488, cardTop: 0, connectorLeft: 574, connectorTop: 108, connectorHeight: 78 },
  { nodeLeft: 748, nodeTop: 318, cardLeft: 684, cardTop: 392, connectorLeft: 770, connectorTop: 356, connectorHeight: 36 },
  { nodeLeft: 908, nodeTop: 182, cardLeft: 846, cardTop: 0, connectorLeft: 930, connectorTop: 108, connectorHeight: 78 },
] as const;

const nodePathProgress = [0.17, 0.36, 0.55, 0.74, 0.9] as const;

const stateStyles = {
  completed: {
    node: "border-[#070f69] text-white shadow-[0_0_0_rgba(124,58,237,0.1),0_2px_6px_rgba(124,58,237,0.24)]",
    card: "border-border/60 shadow-[0_2px_12px_rgba(15,23,42,0.06)]",
    iconBox: "bg-[#ede9fe] text-[#7c3aed]",
    label: "text-muted",
    time: "text-muted",
    connector: "border-border",
  },
  current: {
    node: "border-[#06b6d4] text-white shadow-[0_0_0_rgba(6,182,212,0.14),0_2px_8px_rgba(6,182,212,0.26)]",
    card: "border-[#67e8f9] shadow-[0_4px_20px_rgba(6,182,212,0.11),0_1px_4px_rgba(0,0,0,0.05)]",
    iconBox: "bg-[#ecfeff] text-[#0891b2]",
    label: "text-muted",
    time: "text-[#0891b2]",
    connector: "border-border",
  },
  upcoming: {
    node: "border-[#cbd5e1] text-[#64748b] shadow-[0_2px_8px_rgba(15,23,42,0.12)]",
    card: "border-border/60 shadow-[0_2px_12px_rgba(15,23,42,0.06)]",
    iconBox: "bg-[#f8fafc] text-[#64748b]",
    label: "text-muted",
    time: "text-muted",
    connector: "border-border",
  },
  target: {
    node: "border-[#f59e0b] text-white shadow-[0_0_0_rgba(245,158,11,0.1),0_2px_7px_rgba(245,158,11,0.24)]",
    card: "border-[#fde68a] shadow-[0_4px_16px_rgba(245,158,11,0.09),0_1px_4px_rgba(0,0,0,0.05)]",
    iconBox: "bg-[#fef3c7] text-[#f59e0b]",
    label: "text-[#f59e0b]",
    time: "text-muted",
    connector: "border-[#fde68a]",
  },
} satisfies Record<FlowState, Record<string, string>>;

const nodeBackgrounds = {
  completed:
    "radial-gradient(circle at 33% 33%, rgba(95,89,193,1) 0%, rgba(73,70,171,1) 25%, rgba(51,52,149,1) 50%, rgba(29,33,127,1) 75%, rgba(7,15,105,1) 100%)",
  current:
    "radial-gradient(circle at 33% 33%, rgba(103,232,249,1) 0%, rgba(55,207,231,1) 50%, rgba(30,195,221,1) 75%, rgba(6,182,212,1) 100%)",
  upcoming:
    "radial-gradient(circle at 33% 33%, rgba(248,250,252,1) 0%, rgba(226,232,240,1) 56%, rgba(203,213,225,1) 100%)",
  target:
    "radial-gradient(circle at 33% 33%, rgba(253,230,138,1) 0%, rgba(251,212,106,1) 25%, rgba(249,194,75,1) 50%, rgba(247,176,43,1) 75%, rgba(245,158,11,1) 100%)",
} satisfies Record<FlowState, string>;

export function DayFlowBoard({
  dateKey,
  tasks,
  loading,
  onCreateTask,
  onEditTask,
  onToggleTask,
}: DayFlowBoardProps) {
  const points = buildFlowPoints(tasks);
  const completedCount = tasks.filter((task) => task.status === "done").length;
  const progressRate = tasks.length ? Math.round((completedCount / tasks.length) * 100) : 0;
  const completedPathLength = getLastPointPathProgress(points, (point) => point.task.status === "done");
  const currentPathLength = getLastPointPathProgress(points, (point) => point.state === "current");

  return (
    <section className="overflow-hidden rounded-[20px] bg-canvas shadow-soft">
      <div className="flex flex-col gap-4 px-4 pb-5 pt-5 sm:px-6 lg:px-8 lg:pt-8">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="text-[34px] font-semibold leading-tight text-ink">
              Gün Akışı
            </h1>
            <p className="mt-1 text-sm font-normal leading-[21px] text-muted">
              {loading ? "Bugünün ritmi yükleniyor." : `${formatDateLabel(dateKey)} ritmini takip et.`}
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button variant="secondary" size="sm" className="min-h-11 rounded-[10px] px-4 lg:min-h-0" onClick={onCreateTask}>
              <Plus size={15} /> Görev
            </Button>
            <Link
              href="/dashboard/plan"
              className="inline-flex h-9 min-h-11 items-center justify-center gap-2 rounded-[10px] bg-[#7c3aed] px-4 text-sm font-medium text-white shadow-[0_2px_8px_rgba(124,58,237,0.28)] transition hover:bg-[#6d28d9] lg:min-h-0"
            >
              <Pencil size={15} /> Planı düzenle
            </Link>
          </div>
        </div>

        {points.length > 0 ? (
          <div className="theme-scrollbar -mx-4 snap-x overflow-x-auto px-4 pb-1 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
            <MotionConfig reducedMotion="user">
              <div className="relative mx-auto h-[560px] w-[1036px]">
                <svg
                  aria-hidden="true"
                  className="absolute left-0 top-0 h-[560px] w-[1036px] overflow-visible"
                  viewBox="0 0 1036 560"
                  fill="none"
                >
                  <path d={flowPath} style={{ stroke: "var(--surface-flat)" }} strokeWidth="16" strokeLinecap="round" />
                  <path d={flowPath} stroke="#06b6d4" strokeOpacity={0.14} strokeWidth="10" strokeLinecap="round" />
                  <motion.path
                    d={flowPath}
                    stroke="#06b6d4"
                    strokeWidth="8"
                    strokeLinecap="butt"
                    initial={false}
                    animate={{ pathLength: Math.max(currentPathLength, completedPathLength) }}
                    transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
                  />
                  <motion.path
                    d={flowPath}
                    stroke="#070f69"
                    strokeWidth="6"
                    strokeLinecap="butt"
                    initial={false}
                    animate={{ pathLength: completedPathLength }}
                    transition={{ duration: 1.1, ease: [0.16, 1, 0.3, 1] }}
                  />
                </svg>

                {points.map((point, index) => (
                  <FlowTaskCard
                    key={point.task.id}
                    point={point}
                    index={index}
                    onEditTask={onEditTask}
                  />
                ))}

                {points.map((point) => (
                  <FlowNode
                    key={`${point.task.id}-node`}
                    point={point}
                    onToggleTask={onToggleTask}
                  />
                ))}
              </div>
            </MotionConfig>
          </div>
        ) : (
          <div className="rounded-[18px] border border-dashed border-border bg-white px-5 py-12 text-center">
            <p className="text-base font-semibold text-ink">Bugünün akışı boş.</p>
            <p className="mt-2 text-sm font-medium text-muted">
              İlk görevi ekleyince gün akışı burada saat sırasıyla görünür.
            </p>
            <Button className="mt-5 min-h-11 lg:min-h-0" onClick={onCreateTask}>
              <Plus size={17} /> Görev ekle
            </Button>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-4 border-t border-border/60 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <Legend color="#070f69" label="Tamamlandı" />
          <Legend color="#06b6d4" label="Şu an" />
          <Legend color="#cbd5e1" label="Sıradaki" />
          <Legend color="#f59e0b" label="Hedef" />
        </div>
        <div className="inline-flex w-fit items-center gap-3 rounded-[20px] border border-border bg-white px-4 py-2 shadow-[0_1px_3px_rgba(15,23,42,0.05)]">
          <span className="text-[13px] font-normal text-muted">İlerleme</span>
          <span className="h-1.5 w-20 overflow-hidden rounded-full bg-lilac">
            <motion.span
              className="block h-full rounded-full bg-gradient-to-r from-[#7c3aed] to-[#06b6d4]"
              initial={false}
              animate={{ width: `${progressRate}%` }}
              transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
            />
          </span>
          <span className="text-[13px] font-semibold text-primary">{progressRate}%</span>
        </div>
      </div>
    </section>
  );
}

function FlowTaskCard({
  point,
  index,
  onEditTask,
}: {
  point: FlowPoint;
  index: number;
  onEditTask: (task: AppTask) => void;
}) {
  const styles = stateStyles[point.state];
  const title = point.state === "target" ? "Hedef" : point.task.category;
  const timeLabel =
    point.state === "target" && point.task.status === "done"
      ? "Gün hedefi tamamlandı"
      : `${point.task.startTime}-${point.task.endTime}`;

  return (
    <motion.article
      className={cn(
        "absolute w-[168px] snap-center rounded-[14px] border bg-white px-[12.8px] py-[10.8px]",
        styles.card,
      )}
      style={{ left: point.position.cardLeft, top: point.position.cardTop }}
      initial={{ opacity: 0, y: point.position.cardTop > 200 ? 16 : -16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: "easeOut", delay: index * 0.05 }}
    >
      <div className="flex items-center justify-between">
        <span className={cn("grid size-[30px] place-items-center rounded-[8px]", styles.iconBox)}>
          {point.state === "target" ? <Star size={14} fill="currentColor" /> : <Clock3 size={14} />}
        </span>
        {/* 44px dokunma kutusu; negatif margin kart üst satırını 30px'te tutar. */}
        <button
          type="button"
          onClick={() => onEditTask(point.task)}
          aria-label={`${point.task.title} görevini düzenle`}
          className="group relative -my-[7px] -mr-3 grid size-11 place-items-center rounded-[8px] text-muted transition hover:text-ink"
        >
          <span className="grid size-8 place-items-center rounded-[8px] transition group-hover:bg-lilac/60">
            <MoreHorizontal size={14} />
          </span>
        </button>
      </div>
      <p className={cn("mt-[7px] truncate text-[11px] font-semibold uppercase leading-[15px] tracking-[0.07em]", styles.label)}>
        {title}
      </p>
      <h2 className="mt-[3px] line-clamp-2 min-h-[35px] text-[13px] font-normal leading-[17.55px] text-ink">
        {point.state === "target" ? getTargetTitle(point.task) : point.task.title}
      </h2>
      <p className={cn("mt-[6px] truncate text-[12px] font-normal leading-[16.5px]", styles.time)}>
        {timeLabel}
      </p>

      <span
        className={cn("absolute border-l border-dashed", styles.connector)}
        style={{
          left: point.position.connectorLeft - point.position.cardLeft,
          top: point.position.connectorTop - point.position.cardTop,
          height: point.position.connectorHeight,
        }}
        aria-hidden="true"
      />
    </motion.article>
  );
}

function FlowNode({
  point,
  onToggleTask,
}: {
  point: FlowPoint;
  onToggleTask: (task: AppTask) => void | Promise<unknown>;
}) {
  const styles = stateStyles[point.state];
  const completed = point.task.status === "done";

  return (
    <motion.button
      type="button"
      onClick={() => onToggleTask(point.task)}
      aria-label={`${point.task.title} durumunu değiştir`}
      className={cn(
        "absolute z-10 grid size-11 place-items-center overflow-hidden rounded-full border-[1.6px] p-[1.6px]",
        styles.node,
      )}
      style={{
        left: point.position.nodeLeft,
        top: point.position.nodeTop,
        backgroundImage: nodeBackgrounds[point.state],
      }}
      initial={false}
      animate={{ scale: point.state === "current" ? [1, 1.08, 1] : 1 }}
      transition={{ duration: 1.8, repeat: point.state === "current" ? Infinity : 0, ease: "easeInOut" }}
    >
      <span
        aria-hidden="true"
        className="absolute left-[6px] top-[3px] h-[6px] w-[9px] -rotate-[25deg] bg-white/40"
      />
      {completed ? (
        <Check className="relative z-10" size={14} strokeWidth={2.6} />
      ) : point.state === "target" ? (
        <Star className="relative z-10" size={14} fill="currentColor" />
      ) : point.state === "current" ? (
        <span className="relative z-10 size-2 rounded-full bg-white/95" />
      ) : (
        <Clock3 className="relative z-10" size={14} />
      )}
    </motion.button>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[13px] font-normal leading-[19.5px] text-muted">
      <span className="size-2 rounded-[4px]" style={{ backgroundColor: color }} />
      {label}
    </span>
  );
}

function buildFlowPoints(tasks: AppTask[]): FlowPoint[] {
  const visibleTasks = tasks.length > 5 ? [...tasks.slice(0, 4), tasks[tasks.length - 1]] : tasks;
  const lastIndex = visibleTasks.length - 1;

  return visibleTasks.map((task, index) => {
    const isTarget = index === lastIndex && visibleTasks.length > 1;
    const state = getFlowState(task, isTarget);

    return {
      task,
      state,
      position: flowPositions[index],
    };
  });
}

function getLastPointPathProgress(points: FlowPoint[], predicate: (point: FlowPoint) => boolean) {
  const pointIndex = points.reduce((lastMatchIndex, point, index) => (
    predicate(point) ? index : lastMatchIndex
  ), -1);

  if (pointIndex < 0) {
    return 0;
  }

  return nodePathProgress[pointIndex] ?? 0;
}

function getFlowState(task: AppTask, isTarget: boolean): FlowState {
  if (task.status === "done") return "completed";
  if (isCurrentTask(task)) return "current";
  if (isTarget) return "target";
  return "upcoming";
}

function isCurrentTask(task: AppTask) {
  const now = new Date();
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const start = timeToMinutes(task.startTime);
  const end = timeToMinutes(task.endTime);

  return start !== null && end !== null && currentMinutes >= start && currentMinutes <= end;
}

function timeToMinutes(value: string) {
  const [hour, minute] = value.split(":").map(Number);

  if (!Number.isFinite(hour) || !Number.isFinite(minute)) {
    return null;
  }

  return hour * 60 + minute;
}

function getTargetTitle(task: AppTask) {
  if (task.status === "done") {
    return "Gün hedefi tamamlandı";
  }

  return task.title;
}
