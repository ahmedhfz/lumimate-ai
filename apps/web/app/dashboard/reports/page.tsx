"use client";

import { ArrowRight, BarChart3, CheckCircle2, Flame, Lightbulb, Star, SunMedium, Target, TrendingUp } from "lucide-react";
import Link from "next/link";
import { useDashboardAnalytics } from "@/lib/use-dashboard-data";
import { Card } from "@/components/ui/Card";
import { CompletedTasksChart, XpAreaChart } from "@/components/reports/ReportsCharts";

export default function ReportsPage() {
  const { analytics, loading, dataStatus, error } = useDashboardAnalytics();

  if (loading || dataStatus !== "ready" || !analytics) {
    return (
      <main className="space-y-5">
        <section>
          <h1 className="text-[34px] font-semibold leading-tight text-ink">Raporlar</h1>
          <p className="mt-1.5 text-base font-normal text-[#4F4A68]">Ritmini gerçek görev verilerinle gör.</p>
        </section>
        <Card className={error ? "border-rose/20 bg-pink-50 p-4 text-sm font-semibold text-rose" : "p-5 text-sm font-semibold text-[#4F4A68]"} padding="none">
          {loading ? "Rapor verileri yükleniyor." : error || "Rapor verileri eksik döndü; yanıltıcı skor gösterilmiyor."}
        </Card>
      </main>
    );
  }

  const reports = analytics.reports;
  const completionDelta = reports.completedThisWeek - reports.previousWeekCompleted;
  const xpDelta = reports.xpThisWeek - reports.previousWeekXp;
  const kpis = [
    {
      label: "Haftalık Tamamlanma",
      value: `%${reports.completionRate}`,
      sub: loading ? "Veriler yükleniyor" : `${reports.completedThisWeek} görev tamamlandı`,
      icon: CheckCircle2,
      color: "text-primary bg-lilac",
    },
    {
      label: "Ortalama Günlük Skor",
      value: `${reports.averageDailyScore}/100`,
      sub: completionDelta >= 0 ? `Geçen haftaya göre +${completionDelta}` : `Geçen haftaya göre ${completionDelta}`,
      icon: TrendingUp,
      color: "text-helper bg-blue-100",
    },
    {
      label: "Toplam XP",
      value: `${reports.totalXp} XP`,
      sub: xpDelta >= 0 ? `Bu hafta +${reports.xpThisWeek} XP` : `Geçen haftaya göre ${xpDelta} XP`,
      icon: Star,
      color: "text-success bg-green-100",
    },
  ];
  const insightIcons = [BarChart3, SunMedium, Flame, Target];

  return (
    <main className="space-y-5">
      <section>
        <h1 className="text-[34px] font-semibold leading-tight text-ink">Raporlar</h1>
        <p className="mt-1.5 text-base font-normal text-[#4F4A68]">Ritmini gerçek görev verilerinle gör.</p>
      </section>

      <section className="grid gap-5 md:grid-cols-3">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;

          return (
            <Card key={kpi.label} className="p-5" padding="none">
              <div className="flex items-center gap-3 sm:gap-5 md:flex-col md:items-start md:gap-3 xl:flex-row xl:items-center xl:gap-5">
                <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-[18px] sm:h-16 sm:w-16 sm:rounded-[20px] ${kpi.color}`}>
                  <Icon size={26} className="sm:h-8 sm:w-8" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-base font-semibold text-ink">{kpi.label}</h2>
                  <p className="mt-1.5 text-3xl font-semibold text-primary">{kpi.value}</p>
                  <p className="mt-1.5 text-sm font-medium text-success">{kpi.sub}</p>
                </div>
              </div>
            </Card>
          );
        })}
      </section>

      <section className="grid gap-5 xl:grid-cols-[1.12fr_0.78fr]">
        <Card className="p-5" padding="none">
          <div className="mb-4 flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
              <BarChart3 size={21} className="text-primary" /> Günlere Göre Tamamlanan Görevler
            </h2>
            <span className="rounded-xl border border-border px-3 py-1.5 text-sm font-medium text-[#4F4A68]">Bu Hafta</span>
          </div>
          <p className="mb-3 text-sm font-medium text-[#6B6684]">Grafik, bu hafta hangi günlerde tamamlanan görevlerin yoğunlaştığını gösterir.</p>
          <CompletedTasksChart data={reports.taskChartData} />
        </Card>

        <Card className="p-5" padding="none">
            <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
              <Star size={21} className="text-primary" /> En Verimli Günler
            </h2>
          <p className="mt-1 text-sm font-medium text-[#6B6684]">Tamamlanan görev sayısına göre sıralanır.</p>
          <div className="mt-4 divide-y divide-border">
            {reports.productiveDays.length > 0 ? (
              reports.productiveDays.map((item, index) => (
                <div key={item.day} className="flex items-center gap-3 py-3">
                  <span className="grid h-8 w-8 place-items-center rounded-full bg-lilac text-sm font-semibold text-primary">{index + 1}</span>
                  <span className="flex-1 text-sm font-medium text-ink">{item.day}</span>
                  <span className="text-sm font-semibold text-primary">{item.count} görev</span>
                </div>
              ))
            ) : (
              <div className="rounded-[18px] border border-dashed border-primary/25 bg-lilac/40 p-4 text-sm font-medium text-[#53607C]">
                Henüz tamamlanan görev yok.
              </div>
            )}
          </div>
          <Link href="/dashboard/plan" className="mt-3 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary">
            Planı görüntüle <ArrowRight size={19} />
          </Link>
        </Card>
      </section>

      <section className="grid gap-5 xl:grid-cols-[1.12fr_0.78fr]">
        <Card className="p-5" padding="none">
          <div className="mb-4 flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
              <TrendingUp size={21} className="text-primary" /> XP Kazanımı
            </h2>
            <span className="rounded-xl border border-border px-3 py-1.5 text-sm font-medium text-[#4F4A68]">Bu Hafta</span>
          </div>
          <p className="mb-3 text-sm font-medium text-[#6B6684]">XP, tamamlanan görevlerin öncelik değerine göre artar.</p>
          <XpAreaChart data={reports.xpChartData} />
        </Card>

        <Card className="p-5" padding="none">
          <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
            <Lightbulb size={21} className="text-primary" /> İçgörüler
          </h2>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {reports.insights.map((text, index) => {
              const Icon = insightIcons[index] ?? Lightbulb;

              return (
                <div key={text} className="flex items-center gap-3 rounded-[18px] border border-border bg-hero-lilac p-3">
                  <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-lilac text-primary">
                    <Icon size={22} />
                  </span>
                  <p className="text-sm font-medium leading-6 text-ink">{text}</p>
                </div>
              );
            })}
          </div>
        </Card>
      </section>
    </main>
  );
}
