import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Flame,
  Lightbulb,
  Star,
  SunMedium,
  Target,
  TrendingUp,
} from "lucide-react";
import Link from "next/link";
import { Card } from "@/components/ui/Card";
import { CompletedTasksChart, XpAreaChart } from "@/components/reports/ReportsCharts";

// KPI kartları: raporlar sayfasının üst seviye performans metrikleri.
const kpis = [
  {
    label: "Haftalık Tamamlanma",
    value: "86%",
    sub: "Geçen haftaya göre +12% ↑",
    icon: CheckCircle2,
    color: "text-primary bg-lilac",
  },
  {
    label: "Ortalama Günlük Skor",
    value: "86/100",
    sub: "Geçen haftaya göre +8 ↑",
    icon: TrendingUp,
    color: "text-helper bg-blue-100",
  },
  {
    label: "Toplam XP",
    value: "4.250 XP",
    sub: "Geçen haftaya göre +750 XP ↑",
    icon: Star,
    color: "text-success bg-green-100",
  },
];

// Verimli gün sıralaması: demo görev sayılarını listeler.
const productiveDays = [
  ["Çarşamba", "19 görev"],
  ["Perşembe", "18 görev"],
  ["Salı", "15 görev"],
  ["Cuma", "14 görev"],
  ["Pazartesi", "12 görev"],
];

// İçgörüler: grafiklerden çıkan kısa yorum kartları.
const insights = [
  { text: "Çarşamba en verimli günün.", icon: BarChart3, color: "text-primary bg-lilac" },
  { text: "Sabah bloklarında tamamlanma oranı daha yüksek.", icon: SunMedium, color: "text-success bg-green-100" },
  { text: "Streak'in 12 güne ulaştı! 🔥", icon: Flame, color: "text-rose bg-pink-100" },
  { text: "Yoğun günlerden sonra daha kısa görevler daha iyi çalışıyor.", icon: Target, color: "text-helper bg-blue-100" },
];

export default function ReportsPage() {
  return (
    <main className="space-y-5">
      <section>
        <h1 className="text-[34px] font-semibold leading-tight text-ink">Raporlar</h1>
        <p className="mt-1.5 text-base font-normal text-[#4F4A68]">
          Ritmini gör, kendini daha iyi tanı.
        </p>
      </section>

      {/* Üst metrik kartları. */}
      <section className="grid gap-5 xl:grid-cols-3">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;

          return (
            <Card key={kpi.label} className="p-5" padding="none">
              <div className="flex items-center gap-3 sm:gap-5">
                <span
                  className={`grid h-12 w-12 shrink-0 place-items-center rounded-[18px] sm:h-16 sm:w-16 sm:rounded-[20px] ${kpi.color}`}
                >
                  <Icon size={26} className="sm:h-8 sm:w-8" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-base font-semibold text-ink">{kpi.label}</h2>
                  <p className="mt-1.5 text-3xl font-semibold text-primary">
                    {kpi.value}
                  </p>
                  <p className="mt-1.5 text-sm font-medium text-success">{kpi.sub}</p>
                </div>
              </div>
            </Card>
          );
        })}
      </section>

      {/* Tamamlanan görev grafiği ve en verimli günler listesi. */}
      <section className="grid gap-5 xl:grid-cols-[1.12fr_0.78fr]">
        <Card className="p-5" padding="none">
          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
              <BarChart3 size={21} className="text-primary" /> Günlere Göre
              Tamamlanan Görevler
            </h2>
            <span className="rounded-xl border border-border px-3 py-1.5 text-sm font-medium text-[#4F4A68]">
              Bu Hafta
            </span>
          </div>
          <CompletedTasksChart />
        </Card>

        <Card className="p-5" padding="none">
          <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
            <Star size={21} className="text-primary" /> En Verimli Günler
          </h2>
          <div className="mt-4 divide-y divide-border">
            {productiveDays.map(([day, count], index) => (
              <div key={day} className="flex items-center gap-3 py-3">
                <span
                  className={`grid h-8 w-8 place-items-center rounded-full text-sm font-semibold ${
                    index === 0
                      ? "bg-warning text-white"
                      : index === 1
                        ? "bg-[#D4D8E7] text-[#52607F]"
                        : index === 2
                          ? "bg-[#CC7C45] text-white"
                          : "bg-lilac text-[#52607F]"
                  }`}
                >
                  {index + 1}
                </span>
                <span className="flex-1 text-sm font-medium text-ink">{day}</span>
                <span className="text-sm font-semibold text-primary">{count}</span>
              </div>
            ))}
          </div>
          <Link
            href="/dashboard/reports"
            className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-primary"
          >
            Tüm günleri görüntüle <ArrowRight size={19} />
          </Link>
        </Card>
      </section>

      {/* XP grafiği ve içgörü kartları. */}
      <section className="grid gap-5 xl:grid-cols-[1.12fr_0.78fr]">
        <Card className="p-5" padding="none">
          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
              <TrendingUp size={21} className="text-primary" /> XP Kazanımı
            </h2>
            <span className="rounded-xl border border-border px-3 py-1.5 text-sm font-medium text-[#4F4A68]">
              Bu Hafta
            </span>
          </div>
          <XpAreaChart />
        </Card>

        <Card className="p-5" padding="none">
          <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
            <Lightbulb size={21} className="text-primary" /> İçgörüler
          </h2>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {insights.map((insight) => {
              const Icon = insight.icon;

              return (
                <div
                  key={insight.text}
                  className="flex items-center gap-3 rounded-[18px] border border-border bg-hero-lilac p-3"
                >
                  <span
                    className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl ${insight.color}`}
                  >
                    <Icon size={22} />
                  </span>
                  <p className="text-sm font-medium leading-6 text-ink">{insight.text}</p>
                </div>
              );
            })}
          </div>
          <Link
            href="/dashboard/reports"
            className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-primary"
          >
            Tüm içgörüleri görüntüle <ArrowRight size={19} />
          </Link>
        </Card>
      </section>
    </main>
  );
}
