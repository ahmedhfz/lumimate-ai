"use client";

import { type CSSProperties } from "react";
import { ArrowRight, Check, Circle, Flame, Gift, Medal, Sparkles, Star } from "lucide-react";
import Link from "next/link";
import { assets } from "@/lib/assets";
import { useDashboardAnalytics, useDashboardProfile } from "@/lib/use-dashboard-data";
import { Card } from "@/components/ui/Card";
import { Progress } from "@/components/ui/Progress";
import { AssetImage } from "@/components/ui/AssetImage";
import { RobotMascot } from "@/components/mascot/RobotMascot";

export default function StreakPage() {
  const profile = useDashboardProfile();
  const { analytics, loading, dataStatus, error } = useDashboardAnalytics();

  if (loading || dataStatus !== "ready" || !analytics || !profile) {
    return (
      <main className="space-y-5">
        <section>
          <h1 className="text-[34px] font-semibold leading-tight text-ink">Streak</h1>
          <p className="mt-1.5 text-base font-normal text-[#4F4A68]">Devamlılığını gerçek tamamlanan görevlerinle takip et.</p>
        </section>
        <Card className={error ? "border-rose/20 bg-pink-50 p-4 text-sm font-semibold text-rose" : "p-5 text-sm font-semibold text-[#4F4A68]"} padding="none">
          {loading || !profile ? "Streak verileri yükleniyor." : error || "Streak verileri eksik döndü; yanıltıcı seri gösterilmiyor."}
        </Card>
      </main>
    );
  }

  const { currentStreak, days } = analytics.streak;
  const { totalXp, currentRank } = profile;
  const nextRank = profile.nextRankMinXp ? currentRank + 1 : currentRank;
  const span = profile.nextRankMinXp ? profile.nextRankMinXp - profile.currentRankMinXp : 1;
  const rankProgress = profile.nextRankMinXp
    ? Math.min(100, Math.round(((totalXp - profile.currentRankMinXp) / span) * 100))
    : 100;
  const xpRemaining = profile.nextRankMinXp ? Math.max(profile.nextRankMinXp - totalXp, 0) : 0;
  const rankProgressStyle = {
    "--summary-progress-angle": `${rankProgress * 3.6}deg`,
  } as CSSProperties;

  return (
    <main className="space-y-5">
      <section>
        <h1 className="text-[34px] font-semibold leading-tight text-ink">Streak</h1>
        <p className="mt-1.5 text-base font-normal text-[#4F4A68]">Devamlılığını gerçek tamamlanan görevlerinle takip et.</p>
      </section>

      <section className="grid grid-cols-1 gap-5 xl:grid-cols-[0.78fr_1.55fr]">
        <Card variant="panel" className="grid min-h-[220px] place-items-center gap-4 p-5 text-center sm:grid-cols-[0.9fr_1fr] sm:text-left xl:p-6" padding="none">
          <AssetImage
            src={assets.streakFlame}
            alt="Streak alev görseli"
            className="mx-auto h-32 w-32 max-w-none bg-transparent sm:h-40 sm:w-40 xl:h-32 xl:w-32 2xl:h-44 2xl:w-44"
            imageClassName="object-contain p-1"
            fallback={<div className="grid h-36 w-36 place-items-center rounded-full bg-gradient-to-br from-[#D8C2FF] to-primary text-white shadow-button"><Flame size={68} fill="currentColor" /></div>}
          />
          <div className="text-center">
            <div className="text-5xl font-semibold text-primary xl:text-[56px]">{currentStreak}</div>
            <h2 className="mt-2 text-2xl font-semibold text-ink">Günlük Seri</h2>
            <span className="mt-4 inline-flex items-center gap-2 rounded-full border border-border bg-white px-5 py-2.5 text-sm font-medium text-ink shadow-soft">
              <Check size={19} className="text-success" /> Gerçek veri
            </span>
          </div>
        </Card>

        <Card className="min-w-0 p-5 xl:p-6" padding="none">
          <h2 className="text-lg font-semibold text-ink">Son 10 Gün</h2>
          <div className="mt-5 overflow-x-auto pb-1">
            <div className="grid grid-cols-5 gap-1.5 sm:gap-2 md:grid-cols-10">
              {days.map((day) => {
                const [weekday, date, month] = day.label.split(" ");
                const stateClass = day.state === "done" ? "bg-primary text-white" : "bg-[#C9C7D5] text-white";

                return (
                  <div key={day.label} className={`rounded-2xl border p-2 text-center sm:p-3 ${day.today ? "border-primary/25 bg-lilac" : "border-border/85 bg-white/55"}`}>
                    <p className="text-[11px] font-medium leading-5 text-[#77718E] sm:text-[12px]">
                      {weekday}
                      <span className="block">{date}</span>
                      <span className="block">{month}</span>
                    </p>
                    <span className={`mx-auto mt-3 grid h-8 w-8 place-items-center rounded-full ${stateClass}`}>
                      {day.state === "missed" ? <span className="text-lg">×</span> : <Check size={20} />}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="mt-5 flex flex-wrap gap-6 text-sm font-medium text-[#4F4A68]">
            <span className="inline-flex items-center gap-2"><Circle size={15} fill="#6D4AFF" className="text-primary" />Tamamlandı</span>
            <span className="inline-flex items-center gap-2"><Circle size={15} fill="#C9C7D5" className="text-[#C9C7D5]" />Kaçırıldı</span>
          </div>
        </Card>
      </section>

      <section className="grid gap-5 xl:grid-cols-3">
        <Card className="p-5" padding="none">
          <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
            <Sparkles size={21} className="text-primary" /> XP İlerlemesi
          </h2>
          <div className="mt-5 grid gap-5 sm:grid-cols-[170px_1fr] sm:items-center xl:grid-cols-[128px_1fr] 2xl:grid-cols-[170px_1fr]">
            <div className="summary-progress-ring mx-auto grid h-36 w-36 place-items-center rounded-full sm:h-40 sm:w-40 xl:h-32 xl:w-32 2xl:h-40 2xl:w-40" style={rankProgressStyle}>
              <div className="grid h-28 w-28 place-items-center rounded-full bg-white text-center sm:h-32 sm:w-32 xl:h-24 xl:w-24 2xl:h-32 2xl:w-32">
                <div>
                  <p className="text-sm font-medium text-[#77718E]">Rank</p>
                  <strong className="block text-4xl font-semibold text-ink">{currentRank}</strong>
                </div>
              </div>
            </div>
            <div>
              <p className="text-sm font-medium text-[#77718E]">Toplam XP</p>
              <p className="mt-2 text-xl font-semibold text-ink"><span className="text-primary">{totalXp}</span> XP</p>
              <Progress value={rankProgress} className="mt-4" />
              <div className="mt-4 rounded-[18px] border border-border bg-lilac/70 p-3 text-sm font-medium text-primary">
                Sonraki rank: {nextRank}
                <br />
                {xpRemaining} XP kaldı
              </div>
            </div>
          </div>
        </Card>

        <Card className="p-5" padding="none">
          <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
            <Gift size={21} className="text-primary" /> Sonraki Hedef
          </h2>
          <div className="mt-5 grid gap-4 text-center sm:grid-cols-[112px_1fr] sm:items-center sm:gap-5 sm:text-left">
            <div className="mx-auto grid h-24 w-24 place-items-center rounded-[24px] bg-primary-soft text-white shadow-button sm:h-28 sm:w-28">
              <Medal size={50} />
            </div>
            <div>
              <h3 className="text-xl font-semibold text-ink">Seriyi Koru</h3>
              <p className="mt-2 text-sm font-normal leading-6 text-[#4F4A68]">Her gün en az bir gerçek görevi tamamla.</p>
              <p className="mt-4 text-xl font-semibold text-primary">{currentStreak} gün</p>
              <Progress value={Math.min(100, currentStreak * 10)} className="mt-3" />
            </div>
          </div>
          <span className="mt-5 inline-flex rounded-xl bg-lilac px-4 py-2.5 text-sm font-semibold text-primary">
            <Star size={18} className="mr-2 text-warning" /> +10 XP / görev
          </span>
        </Card>

        <Card className="p-5" padding="none">
          <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
            <Circle size={20} className="text-primary" /> Veri Durumu
          </h2>
          <div className="mt-4 rounded-[18px] border border-border bg-hero-lilac p-4 text-sm font-medium leading-6 text-[#4F4A68]">
            Streak, bu fazda tamamlanan görev günlerinden hesaplanır. Alışkanlık serileri ayrı ekrana taşınana kadar ana sinyal görev tamamlama ritmidir.
          </div>
          <Link href="/dashboard/today" className="mt-4 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary">
            Bugünün görevlerini gör <ArrowRight size={19} />
          </Link>
        </Card>
      </section>

      <Card variant="panel" className="relative overflow-hidden p-0" padding="none">
        <div className="relative z-10 grid gap-4 p-4 sm:p-6 lg:grid-cols-[1fr_300px_120px] lg:items-center">
          <div>
            <h2 className="max-w-[620px] text-2xl font-semibold leading-tight text-ink">Küçük tamamlamalar gerçek ilerleme üretir.</h2>
            <p className="mt-2 text-base font-normal text-[#4F4A68]">Seri, artık demo takviminden değil tamamladığın görevlerden geliyor.</p>
          </div>
          <div className="rounded-[22px] border border-border bg-white/86 p-5 shadow-card backdrop-blur">
            <h3 className="flex items-center gap-2 font-semibold text-ink"><Sparkles size={21} className="text-primary" /> Bugün için öneri</h3>
            <p className="mt-3 text-sm font-normal leading-6 text-[#4F4A68]">Seriyi korumak için bugün tek küçük görevi tamamlaman yeterli.</p>
          </div>
          <RobotMascot small className="mx-auto hidden lg:grid" />
        </div>
      </Card>
    </main>
  );
}
