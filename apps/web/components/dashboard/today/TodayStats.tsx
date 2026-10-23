"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { cn } from "@/lib/utils";
import { CountUp } from "./CountUp";
import { formatCount } from "./today-model";

export const progressHref = "/dashboard/progress";
export const nutritionHref = "/dashboard/nutrition";

/** Okunan bir istatistiğin durumu: yükleniyor, okunamadı ya da hazır (değerleriyle). */
export type StatState<T> = { status: "loading" } | { status: "error" } | ({ status: "ready" } & T);

/** Bugün ekranının üç istatistiği (seri → İlerleme, XP/Rank → İlerleme, kalan kcal → Beslenme). */
export type TodayStatsData = {
  streak: StatState<{ current: number; best: number }>;
  xp: StatState<{ total: number; rankName: string; toNextLabel: string }>;
  /** hasProfile false: beslenme hedefi kurulmamış. */
  kcal: StatState<
    { hasProfile: false } | { hasProfile: true; amount: number; over: boolean; consumed: number; target: number }
  >;
};

const dash = "—";

type KcalReady = Extract<TodayStatsData["kcal"], { status: "ready"; hasProfile: true }>;

/** XP sayacı: 0'dan toplam XP'ye (sayfa hazır olunca). */
function XpCount({ total, countReady }: { total: number; countReady: boolean }) {
  return <CountUp value={countReady ? total : 0} format={formatCount} />;
}

/** Kalan kcal hedeften aşağı sayar (P2 kcalShown); hedef aşıldıysa aşım 0'dan sayar. */
function KcalCount({ kcal, countReady }: { kcal: KcalReady; countReady: boolean }) {
  if (kcal.over) return <CountUp value={countReady ? kcal.amount : 0} format={formatCount} />;
  return (
    <CountUp value={countReady ? kcal.consumed : 0} format={(value) => formatCount(Math.max(0, kcal.target - value))} />
  );
}

/** Hazır olmayan istatistiğin alt satırı: yükleniyor ya da okunamadı (yanıltıcı 0 gösterilmez). */
function pendingLabel(state: { status: "loading" | "error" }) {
  return state.status === "error" ? "Yüklenemedi" : "Yükleniyor…";
}

type StatsProps = {
  stats: TodayStatsData;
  /** Sayaçlar 0'dan başlar; true olunca hedefe sayar (P2 levelReady). */
  countReady: boolean;
};

/** Mobil (P2): üç cam hap. */
export function StatPills({ stats, countReady }: StatsProps) {
  const { streak, xp, kcal } = stats;
  const pillClass =
    "glass-card lm-press flex min-w-0 flex-col items-center justify-center gap-px rounded-[18px] px-[calc(4px*var(--dS))] py-[calc(9px*var(--dS))] text-center text-lm-ink";
  const valueClass = "text-[17px] font-[650] leading-[22px] tracking-[-0.02em]";
  const labelClass = "lm-mut max-w-full truncate text-[12px] font-semibold leading-4";

  return (
    <div
      className="lm-rise mt-d-4 grid grid-cols-3 gap-d-8"
      style={{ animationDelay: "120ms" }}
    >
      <Link href={progressHref} className={pillClass} aria-label={streakAria(streak)}>
        <span className={cn("inline-flex items-center gap-[5px]", valueClass)}>
          <SolarIcon name="flame" variant="duotone" size={16} color="#F6A23A" />
          {streak.status === "ready" ? formatCount(streak.current) : dash}
        </span>
        <span className={labelClass}>gün seri</span>
      </Link>
      <Link href={progressHref} className={pillClass} aria-label={xpAria(xp)}>
        <span className={valueClass}>{xp.status === "ready" ? <XpCount total={xp.total} countReady={countReady} /> : dash}</span>
        <span className={labelClass}>{xp.status === "ready" ? `XP · ${xp.rankName}` : "XP"}</span>
      </Link>
      <Link href={nutritionHref} className={pillClass} aria-label={kcalAria(kcal)}>
        {kcal.status === "ready" && kcal.hasProfile ? (
          <>
            <span className={cn(valueClass, kcal.over && "text-lm-rose-text")}>
              <KcalCount kcal={kcal} countReady={countReady} />
            </span>
            <span className={labelClass}>{kcal.over ? "kcal fazla" : "kcal kaldı"}</span>
          </>
        ) : (
          <>
            <span className={valueClass}>{dash}</span>
            <span className={labelClass}>{kcal.status === "ready" ? "hedef yok" : "kcal"}</span>
          </>
        )}
      </Link>
    </div>
  );
}

function streakAria(streak: TodayStatsData["streak"]) {
  if (streak.status === "loading") return "Seri yükleniyor. İlerleme'yi aç";
  if (streak.status === "error") return "Seri yüklenemedi. İlerleme'yi aç";
  return `${streak.current} gün seri, rekorun ${streak.best} gün. İlerleme'yi aç`;
}

function xpAria(xp: TodayStatsData["xp"]) {
  if (xp.status === "loading") return "XP yükleniyor. İlerleme'yi aç";
  if (xp.status === "error") return "XP yüklenemedi. İlerleme'yi aç";
  return `${formatCount(xp.total)} XP, ${xp.rankName}, ${xp.toNextLabel}. İlerleme'yi aç`;
}

function kcalAria(kcal: TodayStatsData["kcal"]) {
  if (kcal.status === "loading") return "Beslenme yükleniyor. Beslenme'yi aç";
  if (kcal.status === "error") return "Beslenme özeti yüklenemedi. Beslenme'yi aç";
  if (!kcal.hasProfile) return "Beslenme hedefi kurulmamış. Beslenme'yi aç";
  return `${formatCount(kcal.amount)} kcal ${kcal.over ? "fazla" : "kaldı"}. Beslenme'yi aç`;
}

/** Web (P3): "Günün ilerlemesi" kartındaki satırlar (cam kart içinde tint yüzey). */
export function StatRows({ stats, countReady }: StatsProps) {
  const { streak, xp, kcal } = stats;

  return (
    <div className="flex flex-col gap-[8px]">
      <StatRow
        href={progressHref}
        label={streakAria(streak)}
        icon={<SolarIcon name="flame" variant="duotone" size={17} color="#F6A23A" />}
        iconBg="rgba(246, 162, 58, 0.18)"
        title={streak.status === "ready" ? `${formatCount(streak.current)} gün seri` : "Seri"}
        sub={streak.status === "ready" ? `Rekorun ${formatCount(streak.best)} gün` : pendingLabel(streak)}
      />
      <StatRow
        href={progressHref}
        label={xpAria(xp)}
        icon={<SolarIcon name="course-up" size={16} />}
        iconBg="var(--pri-soft)"
        iconColor="var(--pri-text)"
        title={
          xp.status === "ready" ? (
            <>
              <XpCount total={xp.total} countReady={countReady} /> XP · {xp.rankName}
            </>
          ) : (
            "XP"
          )
        }
        sub={xp.status === "ready" ? xp.toNextLabel : pendingLabel(xp)}
      />
      <StatRow
        href={nutritionHref}
        label={kcalAria(kcal)}
        icon={<SolarIcon name="chef-hat-minimalistic" size={16} />}
        iconBg="var(--ok-soft)"
        iconColor="var(--ok-text)"
        title={
          kcal.status === "ready" && kcal.hasProfile ? (
            <span className={kcal.over ? "text-lm-rose-text" : undefined}>
              <KcalCount kcal={kcal} countReady={countReady} /> kcal {kcal.over ? "fazla" : "kaldı"}
            </span>
          ) : (
            "Beslenme"
          )
        }
        sub={
          kcal.status === "ready"
            ? kcal.hasProfile
              ? `${formatCount(kcal.consumed)} / ${formatCount(kcal.target)} kcal`
              : "Hedeflerini kuralım"
            : pendingLabel(kcal)
        }
      />
    </div>
  );
}

function StatRow({
  href,
  label,
  icon,
  iconBg,
  iconColor,
  title,
  sub,
}: {
  href: string;
  label: string;
  icon: ReactNode;
  iconBg: string;
  iconColor?: string;
  title: ReactNode;
  sub: string;
}) {
  return (
    <Link
      href={href}
      aria-label={label}
      className="glass-tint lm-hv flex min-h-[54px] w-full items-center gap-[12px] rounded-[18px] py-[8px] pl-[12px] pr-[10px] text-left text-lm-ink"
    >
      <span
        aria-hidden="true"
        className="grid h-[34px] w-[34px] flex-none place-items-center rounded-[11px]"
        style={{ background: iconBg, color: iconColor }}
      >
        {icon}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-px">
        <span className="truncate text-[15px] font-[650] tracking-[-0.01em]">{title}</span>
        <span className="lm-mut truncate text-[12px] font-medium">{sub}</span>
      </span>
      <SolarIcon name="alt-arrow-right" size={16} className="opacity-55" />
    </Link>
  );
}
