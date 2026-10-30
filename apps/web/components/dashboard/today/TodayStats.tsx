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

/**
 * Hazır olmayan değerin yeri: tire ya da yanıltıcı 0 yerine sakin bir boş çubuk (yüklenirken nabız atar).
 * Durumu bağlantının aria-label'ı söyler.
 */
function PendingValue({ state, className }: { state: { status: "loading" | "error" }; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "block h-[12px] rounded-full bg-lm-track",
        state.status === "loading" && "motion-safe:animate-pulse",
        className,
      )}
    />
  );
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
  // Değer satırı sabit 22 px: sayı, ikon ya da boş çubuk aynı yüksekliği tutar (haplar zıplamaz).
  const valueClass = "inline-flex h-[22px] items-center gap-[5px] text-lm-headline font-semibold";
  const labelClass = "lm-mut max-w-full truncate text-lm-caption font-medium";

  return (
    <div
      className="lm-rise mt-d-4 grid grid-cols-3 gap-d-8"
      style={{ animationDelay: "120ms" }}
    >
      <Link href={progressHref} className={pillClass} aria-label={streakAria(streak)}>
        <span className={valueClass}>
          <SolarIcon name="flame" variant="duotone" size={16} color="#F6A23A" />
          {streak.status === "ready" ? formatCount(streak.current) : <PendingValue state={streak} className="w-[20px]" />}
        </span>
        <span className={labelClass}>gün seri</span>
      </Link>
      <Link href={progressHref} className={pillClass} aria-label={xpAria(xp)}>
        <span className={valueClass}>
          {xp.status === "ready" ? (
            <XpCount total={xp.total} countReady={countReady} />
          ) : (
            <PendingValue state={xp} className="w-[32px]" />
          )}
        </span>
        <span className={labelClass}>{xp.status === "ready" ? `XP · ${xp.rankName}` : "XP"}</span>
      </Link>
      <Link href={nutritionHref} className={pillClass} aria-label={kcalAria(kcal)}>
        {kcal.status === "ready" && kcal.hasProfile ? (
          <>
            <span className={kcal.over ? `${valueClass} text-lm-rose-text` : valueClass}>
              <KcalCount kcal={kcal} countReady={countReady} />
            </span>
            <span className={labelClass}>{kcal.over ? "kcal fazla" : "kcal kaldı"}</span>
          </>
        ) : kcal.status === "ready" ? (
          <>
            <span className={valueClass}>
              <SolarIcon name="chef-hat-minimalistic" size={18} color="var(--ok-text)" />
            </span>
            <span className={labelClass}>hedef yok</span>
          </>
        ) : (
          <>
            <span className={valueClass}>
              <PendingValue state={kcal} className="w-[40px]" />
            </span>
            <span className={labelClass}>kcal</span>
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
  return `${formatCount(kcal.amount)} kcal ${kcal.over ? "fazla" : "kaldı"}, ${formatCount(kcal.consumed)} / ${formatCount(kcal.target)} kcal. Beslenme'yi aç`;
}

/** Hazır olmayan satırın başlığı: yüklenirken boş çubuk, okunamadıysa kısa not (ayrıntı aria-label'da). */
function pendingTitle(state: { status: "loading" | "error" }, name: string) {
  return state.status === "error" ? (
    <span className="lm-mut font-medium">{name} yüklenemedi</span>
  ) : (
    <PendingValue state={state} className="w-[96px]" />
  );
}

/**
 * Web (P3): "Günün ilerlemesi" kartındaki satırlar (cam kart içinde tint yüzey). Her satır tek değer taşır; rekor,
 * sonraki rank ve tüketilen/hedef kcal İlerleme ve Beslenme'de (ve satırın aria-label'ında).
 */
export function StatRows({ stats, countReady }: StatsProps) {
  const { streak, xp, kcal } = stats;

  return (
    <div className="flex flex-col gap-[8px]">
      <StatRow
        href={progressHref}
        label={streakAria(streak)}
        icon={<SolarIcon name="flame" variant="duotone" size={17} color="#F6A23A" />}
        iconBg="rgba(246, 162, 58, 0.18)"
        title={streak.status === "ready" ? `${formatCount(streak.current)} gün seri` : pendingTitle(streak, "Seri")}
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
            pendingTitle(xp, "XP")
          )
        }
      />
      <StatRow
        href={nutritionHref}
        label={kcalAria(kcal)}
        icon={<SolarIcon name="chef-hat-minimalistic" size={16} />}
        iconBg="var(--ok-soft)"
        iconColor="var(--ok-text)"
        title={
          kcal.status === "ready" ? (
            kcal.hasProfile ? (
              <span className={kcal.over ? "text-lm-rose-text" : undefined}>
                <KcalCount kcal={kcal} countReady={countReady} /> kcal {kcal.over ? "fazla" : "kaldı"}
              </span>
            ) : (
              "Beslenme hedefi yok"
            )
          ) : (
            pendingTitle(kcal, "Beslenme")
          )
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
}: {
  href: string;
  label: string;
  icon: ReactNode;
  iconBg: string;
  iconColor?: string;
  title: ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-label={label}
      className="glass-tint lm-hv flex min-h-[52px] w-full items-center gap-[12px] rounded-[18px] py-[8px] pl-[12px] pr-[10px] text-left text-lm-ink"
    >
      <span
        aria-hidden="true"
        className="grid h-[34px] w-[34px] flex-none place-items-center rounded-[11px]"
        style={{ background: iconBg, color: iconColor }}
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1 truncate text-lm-body font-semibold">{title}</span>
      <SolarIcon name="alt-arrow-right" size={16} className="opacity-55" />
    </Link>
  );
}
