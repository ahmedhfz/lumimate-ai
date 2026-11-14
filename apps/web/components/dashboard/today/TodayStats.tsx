"use client";

import Link from "next/link";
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

/** Kürenin altındaki üç istatistik: kartsız, ince çizgilerle ayrılmış sütunlar; her biri kendi sayfasına gider. */
export function StatStrip({ stats, countReady }: StatsProps) {
  const { streak, xp, kcal } = stats;
  const cellClass =
    "lm-press flex min-w-0 flex-col items-center gap-[1px] px-d-8 py-d-6 text-center text-lm-ink [&:not(:first-child)]:border-l [&:not(:first-child)]:border-[var(--line)]";
  // Değer satırı sabit 22 px: sayı, ikon ya da boş çubuk aynı yüksekliği tutar (hücreler zıplamaz).
  const valueClass = "inline-flex h-[22px] items-center gap-[5px] text-lm-headline font-semibold";
  const labelClass = "lm-mut max-w-full truncate text-lm-caption font-medium";

  return (
    <div className="lm-rise mt-d-4 grid w-full grid-cols-3" style={{ animationDelay: "120ms" }}>
      <Link href={progressHref} className={cellClass} aria-label={streakAria(streak)}>
        <span className={valueClass}>
          {/* Seri görevlerden hesaplanır: görev rengi (mor), İlerleme'deki alev ve kandille aynı. */}
          <SolarIcon name="flame" variant="duotone" size={16} color="var(--pri)" />
          {streak.status === "ready" ? formatCount(streak.current) : <PendingValue state={streak} className="w-[20px]" />}
        </span>
        <span className={labelClass}>gün seri</span>
      </Link>
      <Link href={progressHref} className={cellClass} aria-label={xpAria(xp)}>
        <span className={valueClass}>
          {xp.status === "ready" ? (
            <XpCount total={xp.total} countReady={countReady} />
          ) : (
            <PendingValue state={xp} className="w-[32px]" />
          )}
        </span>
        <span className={labelClass}>{xp.status === "ready" ? `XP · ${xp.rankName}` : "XP"}</span>
      </Link>
      <Link href={nutritionHref} className={cellClass} aria-label={kcalAria(kcal)}>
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
