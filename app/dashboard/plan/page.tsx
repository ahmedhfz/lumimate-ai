"use client";

import {
  BarChart3,
  CalendarDays,
  Clock3,
  Dumbbell,
  Grid2X2,
  Heart,
  Mail,
  Play,
  Sparkles,
  Zap,
} from "lucide-react";
import { planBlocks } from "@/lib/mock-data";
import { useLocalStorage } from "@/lib/use-local-storage";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { RobotMascot } from "@/components/mascot/RobotMascot";

// Plan blok renkleri: günlük akış kartlarındaki ikon zeminleri.
const accentMap = {
  purple: "bg-primary-soft text-white",
  blue: "bg-blue-100 text-helper",
  green: "bg-green-100 text-success",
  orange: "bg-orange-100 text-warning",
  pink: "bg-pink-100 text-rose",
};

// Plan blok ikonları: accent anahtarından ikon seçimi.
const blockIcons = {
  purple: Zap,
  blue: Mail,
  green: BarChart3,
  orange: Dumbbell,
  pink: Heart,
};

// Haftalık görünüm başlıkları: demo haftanın günleri.
const weekDays = [
  { day: "Pzt", date: "19 May" },
  { day: "Sal", date: "20 May" },
  { day: "Çar", date: "21 May" },
  { day: "Per", date: "22 May", today: true },
  { day: "Cum", date: "23 May" },
  { day: "Cmt", date: "24 May" },
  { day: "Paz", date: "25 May" },
];

// Haftalık takvim etkinlikleri: demo blokları gün ve saatlere dağıtır.
const weeklyEvents = [
  { day: 0, start: "08:00", end: "10:00", title: "Odak Zamanı", type: "focus" },
  { day: 0, start: "10:30", end: "12:30", title: "Proje Çalışması", type: "focus" },
  { day: 0, start: "12:30", end: "13:30", title: "Öğle Arası", type: "meal" },
  { day: 0, start: "14:00", end: "15:00", title: "Toplantı", type: "meeting" },
  { day: 0, start: "18:00", end: "19:00", title: "Spor", type: "health" },
  { day: 1, start: "08:00", end: "10:00", title: "Odak Zamanı", type: "focus" },
  { day: 1, start: "10:30", end: "12:30", title: "Proje Çalışması", type: "focus" },
  { day: 1, start: "14:00", end: "15:30", title: "Odak Zamanı", type: "focus" },
  { day: 1, start: "16:00", end: "17:00", title: "Toplantı", type: "meeting" },
  { day: 1, start: "18:00", end: "19:00", title: "Spor", type: "health" },
  { day: 2, start: "08:00", end: "10:00", title: "Odak Zamanı", type: "focus" },
  { day: 2, start: "10:30", end: "12:30", title: "Proje Çalışması", type: "focus" },
  { day: 2, start: "14:00", end: "14:30", title: "Toplantı", type: "meeting" },
  { day: 2, start: "16:00", end: "17:30", title: "Odak Zamanı", type: "focus" },
  { day: 2, start: "18:00", end: "19:00", title: "Spor", type: "health" },
  { day: 3, start: "08:00", end: "10:00", title: "Odak Zamanı", type: "focus" },
  { day: 3, start: "10:30", end: "12:30", title: "Proje Çalışması", type: "focus" },
  { day: 3, start: "13:30", end: "15:30", title: "Proje Çalışması", type: "focus" },
  { day: 3, start: "16:00", end: "17:00", title: "E-posta & İdari İşler", type: "admin" },
  { day: 3, start: "18:00", end: "19:00", title: "Spor", type: "health" },
  { day: 4, start: "08:00", end: "10:00", title: "Odak Zamanı", type: "focus" },
  { day: 4, start: "10:30", end: "12:30", title: "Spor", type: "health" },
  { day: 4, start: "12:30", end: "13:30", title: "Öğle Arası", type: "meal" },
  { day: 4, start: "13:30", end: "15:30", title: "Odak Zamanı", type: "focus" },
  { day: 4, start: "16:00", end: "17:30", title: "Odak Zamanı", type: "focus" },
  { day: 6, start: "16:00", end: "17:00", title: "Planlama", type: "meal" },
  { day: 6, start: "17:30", end: "18:30", title: "Kişisel Gelişim", type: "personal" },
];

// Etkinlik kategori stilleri: haftalık takvim bloklarının renkleri.
const categoryStyles = {
  focus: "border-primary/18 bg-lilac text-primary",
  meeting: "border-helper/20 bg-blue-50 text-helper",
  admin: "border-helper/18 bg-blue-50 text-helper",
  health: "border-success/20 bg-green-50 text-success",
  meal: "border-warning/20 bg-orange-50 text-warning",
  personal: "border-[#A855F7]/20 bg-purple-50 text-[#7C3AED]",
};

// Günlük görünüm: gün içi bloklar, sıradaki blok ve özet kartları.
function DailyPlanView({
  activeBlock,
  onStartBlock,
}: {
  activeBlock: boolean;
  onStartBlock: () => void;
}) {
  return (
    <>
      <Card className="p-5" padding="none">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
            <CalendarDays size={21} className="text-primary" /> Günlük Akış
          </h2>
          <span className="text-sm font-medium text-[#77718E]">
            22 Mayıs Perşembe
          </span>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 rounded-[18px] bg-hero-lilac p-3 text-center md:grid-cols-4">
          {[
            ["Toplam Blok", "5"],
            ["Odak Süresi", "3s 30d"],
            ["Boş Aralık", "2"],
            ["Tamamlama", "%67"],
          ].map((item, index) => (
            <div
              key={item[0]}
              className={
                index % 2
                  ? "border-l border-[#D8CCE9] md:border-l"
                  : "md:border-l md:first:border-l-0"
              }
            >
              <p className="text-[11px] font-medium text-[#77718E]">
                {item[0]}
              </p>
              <strong className="mt-1 block text-lg font-semibold text-primary">
                {item[1]}
              </strong>
            </div>
          ))}
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-5">
          {planBlocks.map((block) => {
            const Icon = blockIcons[block.accent as keyof typeof blockIcons];

            return (
              <div
                key={block.title}
                className="min-h-[170px] rounded-[18px] border border-border/80 bg-white/70 p-3"
              >
                <div className="flex items-start justify-between gap-2 border-b border-border/70 pb-3">
                  <span
                    className={`grid h-10 w-10 shrink-0 place-items-center rounded-2xl ${
                      accentMap[block.accent as keyof typeof accentMap]
                    }`}
                  >
                    <Icon size={20} />
                  </span>
                  <span className="rounded-full bg-lilac px-2.5 py-1 text-[11px] font-semibold text-primary">
                    {block.time}
                  </span>
                </div>

                <div className="mt-3">
                  <h3 className="text-sm font-semibold text-ink">
                    {block.title}
                  </h3>
                  <p className="mt-1 text-xs font-normal leading-5 text-[#77718E]">
                    {block.description}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <section className="grid gap-4 xl:grid-cols-3">
        <Card className="p-5" padding="none">
          <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
            <Clock3 size={21} className="text-primary" /> Sıradaki Blok
          </h2>
          <div className="mt-4 rounded-[18px] bg-hero-lilac p-4">
            <div className="flex items-center gap-3">
              <span className="grid h-11 w-11 place-items-center rounded-full bg-primary-soft text-white shadow-button">
                <Zap size={22} />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-semibold text-ink">Odak Zamanı</h3>
                <p className="text-xs font-medium text-[#4F4A68]">
                  08:00 - 10:00
                </p>
              </div>
              <Button
                variant={activeBlock ? "soft" : "secondary"}
                size="sm"
                className="shrink-0"
                onClick={onStartBlock}
              >
                <Play size={17} /> {activeBlock ? "Başladı" : "Başla"}
              </Button>
            </div>
          </div>
        </Card>

        <Card className="p-5" padding="none">
          <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
            <Clock3 size={21} className="text-primary" /> Boş Zaman
          </h2>
          <div className="mt-4 flex flex-wrap gap-2">
            {["12:30 - 14:00", "15:30 - 16:30"].map((time) => (
              <span
                key={time}
                className="rounded-xl border border-border bg-lilac px-3 py-2 text-xs font-semibold text-primary"
              >
                {time}
              </span>
            ))}
          </div>
        </Card>

        <Card className="p-5" padding="none">
          <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
            <BarChart3 size={21} className="text-primary" /> Haftalık Özet
          </h2>
          <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
            {[
              ["Blok", "18"],
              ["Süre", "12s 30d"],
              ["Tamamlanan", "12"],
              ["Oran", "%67"],
            ].map((item) => (
              <div key={item[0]} className="rounded-xl bg-lilac/70 p-3">
                <p className="text-xs font-medium text-[#77718E]">{item[0]}</p>
                <p className="mt-1 font-semibold text-primary">{item[1]}</p>
              </div>
            ))}
          </div>
        </Card>
      </section>
    </>
  );
}

// Haftalık görünüm: gün sütunları içinde etkinlik bloklarını listeler.
function WeeklyCalendarView() {
  return (
    <Card className="p-5" padding="none">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
          <Grid2X2 size={21} className="text-primary" /> Haftalık Akış
        </h2>
        <span className="text-sm font-medium text-[#77718E]">19 - 25 Mayıs</span>
      </div>

      <div className="mt-4 overflow-x-auto pb-1">
        <div className="grid min-w-[880px] grid-cols-7 gap-3">
          {weekDays.map((day, dayIndex) => {
            const dayEvents = weeklyEvents
              .filter((event) => event.day === dayIndex)
              .slice(0, 5);
            const extraCount =
              weeklyEvents.filter((event) => event.day === dayIndex).length -
              dayEvents.length;

            return (
              <div
                key={day.day}
                className={cn(
                  "min-h-[290px] rounded-[18px] border border-border/80 bg-white/70 p-3",
                  day.today && "border-primary/25 bg-lilac/60",
                )}
              >
                <div className="flex items-start justify-between gap-2 border-b border-border/70 pb-3">
                  <div>
                    <div className="font-semibold text-ink">{day.day}</div>
                    <div className="mt-0.5 text-xs font-medium text-[#77718E]">
                      {day.date}
                    </div>
                  </div>
                  {day.today ? (
                    <span className="grid h-6 w-6 place-items-center rounded-full bg-primary text-[11px] font-bold text-white">
                      22
                    </span>
                  ) : null}
                </div>

                <div className="mt-3 space-y-2">
                  {dayEvents.map((event) => (
                    <div
                      key={`${event.day}-${event.start}-${event.title}`}
                      className={cn(
                        "rounded-xl border px-2.5 py-2",
                        categoryStyles[event.type as keyof typeof categoryStyles],
                      )}
                    >
                      <div className="truncate text-[11px] font-semibold leading-4">
                        {event.title}
                      </div>
                      <div className="mt-0.5 text-[10px] font-medium opacity-75">
                        {event.start} - {event.end}
                      </div>
                    </div>
                  ))}
                  {extraCount > 0 ? (
                    <div className="rounded-xl border border-border bg-white px-2.5 py-2 text-[11px] font-semibold text-[#77718E]">
                      +{extraCount} blok daha
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap gap-3 border-t border-border/80 pt-3 text-xs font-medium text-[#4F4A68]">
        {[
          ["Odak", "bg-primary"],
          ["Toplantı", "bg-helper"],
          ["İdari iş", "bg-blue-200"],
          ["Sağlık", "bg-success"],
          ["Yemek", "bg-warning"],
        ].map(([label, color]) => (
          <span key={label} className="inline-flex items-center gap-2">
            <span className={`h-2.5 w-2.5 rounded-full ${color}`} />
            {label}
          </span>
        ))}
      </div>
    </Card>
  );
}

export default function PlanPage() {
  // Plan sayfası state'i: görünüm modu ve demo aksiyon geri bildirimi.
  const [viewMode, setViewMode] = useLocalStorage<"daily" | "weekly">(
    "gorev-takip:plan:view-mode",
    "daily",
  );
  const [activeBlock, setActiveBlock] = useLocalStorage(
    "gorev-takip:plan:active-block",
    false,
  );
  const [planSuggestion, setPlanSuggestion] = useLocalStorage(
    "gorev-takip:plan:suggestion",
    "Gününü ve haftanı sakin şekilde düzenle.",
  );

  return (
    <main className="space-y-5">
      <section className="flex max-w-[720px] flex-col gap-4">
        <div>
          <h1 className="text-[34px] font-semibold leading-tight text-ink">Plan</h1>
          <p className="mt-1.5 text-base font-normal text-[#4F4A68]">
            {planSuggestion}
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <div className="grid h-12 min-w-[254px] grid-cols-2 rounded-[16px] border border-border bg-white p-1 shadow-soft">
            <button
              onClick={() => setViewMode("daily")}
              className={cn(
                "inline-flex items-center justify-center gap-2 rounded-[13px] px-4 text-sm font-medium transition",
                viewMode === "daily"
                  ? "bg-primary-soft text-white shadow-button"
                  : "text-[#4F4A68] hover:bg-lilac hover:text-primary",
              )}
            >
              <CalendarDays size={18} /> Günlük
            </button>
            <button
              onClick={() => setViewMode("weekly")}
              className={cn(
                "inline-flex items-center justify-center gap-2 rounded-[13px] px-4 text-sm font-medium transition",
                viewMode === "weekly"
                  ? "bg-primary-soft text-white shadow-button"
                  : "text-[#4F4A68] hover:bg-lilac hover:text-primary",
              )}
            >
              <Grid2X2 size={18} /> Haftalık
            </button>
          </div>
          <Button
            variant="secondary"
            onClick={() =>
              setPlanSuggestion(
                "Bugün için odağı sabaha aldım, boş aralıkları korudum ve akşamı hafiflettim.",
              )
            }
          >
            <Sparkles size={21} /> Sade plan öner
          </Button>
        </div>
      </section>

      {viewMode === "daily" ? (
        <DailyPlanView
          activeBlock={activeBlock}
          onStartBlock={() => {
            setActiveBlock(true);
            setPlanSuggestion("Odak bloğu başladı. Bir sonraki adım netleşti.");
          }}
        />
      ) : (
        <WeeklyCalendarView />
      )}

      <Card variant="panel" className="overflow-hidden px-6 py-4" padding="none">
        <div className="relative z-10 flex items-center gap-4">
          <RobotMascot small className="hidden sm:grid" />
          <div>
            <h2 className="text-xl font-semibold text-ink">
              Planını hafif tutmak da ilerlemedir.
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
