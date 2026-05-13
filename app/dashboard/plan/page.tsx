import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  CalendarDays,
  Check,
  Clock3,
  Dumbbell,
  Ellipsis,
  Grid2X2,
  Heart,
  Mail,
  Play,
  Sparkles,
  Zap,
} from "lucide-react";
import { planBlocks, weekStrip } from "@/lib/mock-data";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { RobotMascot } from "@/components/mascot/RobotMascot";

const accentMap = {
  purple: "bg-primary-soft text-white",
  blue: "bg-blue-100 text-helper",
  green: "bg-green-100 text-success",
  orange: "bg-orange-100 text-warning",
  pink: "bg-pink-100 text-rose",
};

const blockIcons = {
  purple: Zap,
  blue: Mail,
  green: BarChart3,
  orange: Dumbbell,
  pink: Heart,
};

export default function PlanPage() {
  return (
    <main className="space-y-5">
      <section className="flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <h1 className="text-[34px] font-semibold leading-tight text-ink">Plan</h1>
          <p className="mt-1.5 text-base font-normal text-[#4F4A68]">
            Gününü ve haftanı sakin şekilde düzenle.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <div className="grid h-12 grid-cols-2 rounded-[16px] border border-border bg-white p-1 shadow-soft">
            <button className="inline-flex items-center justify-center gap-2 rounded-[13px] bg-primary-soft px-5 text-sm font-medium text-white shadow-button">
              <CalendarDays size={18} /> Günlük
            </button>
            <button className="inline-flex items-center justify-center gap-2 rounded-[13px] px-5 text-sm font-medium text-[#4F4A68]">
              <Grid2X2 size={18} /> Haftalık
            </button>
          </div>
          <Button variant="secondary">
            <Sparkles size={21} /> Bugün için sade plan öner
          </Button>
        </div>
      </section>

      <section className="grid gap-5 xl:grid-cols-[1.22fr_0.9fr]">
        <Card className="p-5" padding="none">
          <h2 className="text-lg font-semibold text-ink">
            Bugün · 22 Mayıs Perşembe
          </h2>
          <div className="mt-4 space-y-2">
            {planBlocks.map((block) => {
              const Icon = blockIcons[block.accent as keyof typeof blockIcons];

              return (
                <div
                  key={block.title}
                  className="grid grid-cols-[60px_20px_50px_1fr_40px] items-center gap-3 border-b border-border py-2.5 last:border-b-0"
                >
                  <div className="text-sm font-semibold leading-6 text-ink">
                    {block.time.split(" - ").map((time) => (
                      <div key={time}>{time}</div>
                    ))}
                  </div>
                  <div className="flex h-full flex-col items-center">
                    <span
                      className={`mt-6 h-2.5 w-2.5 rounded-full ${
                        block.accent === "purple"
                          ? "bg-primary"
                          : block.accent === "blue"
                            ? "bg-helper"
                            : block.accent === "green"
                              ? "bg-success"
                              : block.accent === "orange"
                                ? "bg-warning"
                                : "bg-rose"
                      }`}
                    />
                    <span className="h-full w-px bg-border" />
                  </div>
                  <span
                    className={`grid h-12 w-12 place-items-center rounded-full ${
                      accentMap[block.accent as keyof typeof accentMap]
                    }`}
                  >
                    <Icon size={22} />
                  </span>
                  <div>
                    <h3 className="text-base font-semibold text-ink">
                      {block.title}
                    </h3>
                    <p className="text-sm font-normal text-[#4F4A68]">
                      {block.time}
                    </p>
                  </div>
                  <button className="grid h-9 w-9 place-items-center rounded-xl border border-border bg-white text-primary shadow-soft">
                    <Ellipsis size={19} />
                  </button>
                </div>
              );
            })}
          </div>
        </Card>

        <div className="space-y-4">
          <Card className="p-5" padding="none">
            <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
              <BarChart3 size={21} className="text-primary" /> Haftalık Özet
            </h2>
            <div className="mt-4 grid grid-cols-4 rounded-[18px] bg-hero-lilac p-4 text-center">
              {[
                ["Toplam Blok", "18", "blok"],
                ["Odak Süresi", "12s 30d", "süre"],
                ["Tamamlanan", "12", "blok"],
                ["Tamamlama", "%67", "oran"],
              ].map((item, index) => (
                <div
                  key={item[0]}
                  className={index ? "border-l border-[#D8CCE9]" : ""}
                >
                  <p className="text-xs font-medium text-[#77718E]">
                    {item[0]}
                  </p>
                  <strong className="mt-1.5 block text-xl font-semibold text-primary">
                    {item[1]}
                  </strong>
                  <p className="text-xs font-normal text-[#77718E]">
                    {item[2]}
                  </p>
                </div>
              ))}
            </div>
          </Card>

          <Card className="p-5" padding="none">
            <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
              <Clock3 size={21} className="text-primary" /> Sıradaki Blok
            </h2>
            <div className="mt-4 flex items-center gap-4 rounded-[18px] bg-hero-lilac p-4">
              <span className="grid h-12 w-12 place-items-center rounded-full bg-primary-soft text-white shadow-button">
                <Zap size={23} />
              </span>
              <div className="flex-1">
                <h3 className="text-base font-semibold text-ink">Odak Zamanı</h3>
                <p className="text-sm font-medium text-[#4F4A68]">08:00 - 10:00</p>
                <p className="text-sm font-normal text-[#77718E]">
                  Derin çalışma ve proje ilerletme.
                </p>
              </div>
              <Button variant="secondary">
                <Play size={20} /> Başla
              </Button>
            </div>
          </Card>

          <Card className="p-5" padding="none">
            <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
              <Clock3 size={21} className="text-primary" /> Boş Zaman Penceresi
            </h2>
            <p className="mt-2.5 text-sm font-normal text-[#4F4A68]">
              Bugünün uygun olduğu aralıklar
            </p>
            <div className="mt-3 flex flex-wrap gap-3">
              {["12:30 - 14:00", "15:30 - 16:30"].map((time) => (
                <span
                  key={time}
                  className="rounded-xl border border-border bg-lilac px-4 py-2 text-sm font-semibold text-primary"
                >
                  {time}
                </span>
              ))}
            </div>
            <p className="mt-3 text-sm font-normal text-[#4F4A68]">
              Bu aralıkları planına ekleyebilirsin.
            </p>
          </Card>
        </div>
      </section>

      <Card className="p-3.5" padding="none">
        <div className="grid grid-cols-[38px_1fr_38px] items-center gap-3">
          <button className="grid h-9 w-9 place-items-center rounded-xl border border-border text-primary">
            <ArrowLeft size={20} />
          </button>
          <div className="grid gap-2 md:grid-cols-7">
            {weekStrip.map((day) => (
              <div
                key={day.day}
                className={`rounded-[16px] p-3 text-center ${
                  day.active
                    ? "border border-primary/20 bg-lilac"
                    : "border border-transparent"
                }`}
              >
                <p className="font-semibold text-ink">{day.day}</p>
                <p className="text-xs font-normal text-[#77718E]">{day.date}</p>
                <span
                  className={`mx-auto mt-2.5 grid h-8 w-8 place-items-center rounded-full ${
                    day.active ? "bg-primary text-white" : "bg-lilac text-primary"
                  }`}
                >
                  <Check size={19} />
                </span>
                <p className="mt-2 text-sm font-medium text-[#4F4A68]">
                  {day.blocks} blok
                </p>
              </div>
            ))}
          </div>
          <button className="grid h-9 w-9 place-items-center rounded-xl border border-border text-primary">
            <ArrowRight size={20} />
          </button>
        </div>
      </Card>

      <Card variant="panel" className="overflow-hidden px-6 py-4" padding="none">
        <div className="relative z-10 flex items-center gap-4">
          <RobotMascot small className="hidden sm:grid" />
          <div>
            <h2 className="text-xl font-semibold text-ink">
              Planını hafif tutmak da ilerlemedir. 💜
            </h2>
            <p className="mt-1 text-sm font-normal text-[#4F4A68]">
              Küçük adımlar, büyük dönüşümler getirir.
            </p>
          </div>
        </div>
      </Card>
    </main>
  );
}
