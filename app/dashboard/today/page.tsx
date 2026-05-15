import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock3,
  Heart,
  Mail,
  Play,
  Quote,
  Smile,
  Sparkles,
  Star,
  Wind,
  Zap,
} from "lucide-react";
import { assets } from "@/lib/assets";
import { todayTasks } from "@/lib/mock-data";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { AssetImage } from "@/components/ui/AssetImage";
import { RobotMascot } from "@/components/mascot/RobotMascot";

const moodItems = [
  { label: "İyiyim", icon: Smile, color: "text-success" },
  { label: "Yorgunum", icon: Smile, color: "text-warning" },
  { label: "Plansızım", icon: Zap, color: "text-helper" },
  { label: "Motivasyonsuzum", icon: Smile, color: "text-[#A855F7]" },
];

const taskIcons = {
  mail: Mail,
  chart: Zap,
  book: BookOpen,
};

const accentMap = {
  blue: "bg-blue-100 text-helper",
  green: "bg-green-100 text-success",
  purple: "bg-lilac text-primary",
};

export default function TodayPage() {
  return (
    <main className="space-y-5">
      <section className="flex flex-col justify-between gap-3 lg:flex-row lg:items-end">
        <div>
          <h1 className="text-[34px] font-semibold leading-tight tracking-normal text-ink">
            Günaydın Ahmed 👋
          </h1>
          <p className="mt-1.5 text-base font-normal text-[#4F4A68]">
            Bugünü birlikte sadeleştirelim.
          </p>
        </div>
      </section>

      <Card
        variant="panel"
        className="relative min-h-[250px] overflow-hidden p-6 xl:p-8"
        padding="none"
      >
        <div className="grid gap-6 lg:grid-cols-[1fr_240px] lg:items-center xl:grid-cols-[1fr_280px]">
          <div>
            <h2 className="text-2xl font-semibold text-ink">
              Bugün nasıl hissediyorsun?
            </h2>
            <div className="mt-5 flex flex-wrap gap-3">
              {moodItems.map((mood) => {
                const Icon = mood.icon;

                return (
                  <button
                    key={mood.label}
                    className="inline-flex h-12 items-center gap-2.5 rounded-full border border-border bg-white px-5 text-sm font-semibold text-ink shadow-soft transition hover:-translate-y-0.5 hover:border-primary/30"
                  >
                    <Icon size={21} className={mood.color} />
                    {mood.label}
                  </button>
                );
              })}
            </div>
            <div className="my-5 h-px bg-border" />
            <p className="text-base font-normal text-[#4F4A68]">
              Bugün seni yormadan ilerletecek sade bir plan hazırlayabilirim.
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Button size="lg">
                <CalendarDays size={20} /> Bugünü planla
              </Button>
              <Button variant="secondary" size="lg">
                <Heart size={20} /> Beni motive et
              </Button>
              <Button variant="secondary" size="lg">
                <CheckCircle2 size={20} /> Sadece 1 görev seç
              </Button>
            </div>
          </div>
          <RobotMascot className="mx-auto" />
        </div>
      </Card>

      <section className="grid gap-5 xl:grid-cols-[0.95fr_0.95fr_1.1fr]">
        <Card className="p-5" padding="none">
          <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
            <Star size={21} className="text-primary" /> Sıradaki En Mantıklı
            Adım
          </h2>
          <div className="mt-4 rounded-[20px] bg-hero-lilac p-5 text-center">
            <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-primary-soft text-white shadow-button">
              <Zap size={26} />
            </div>
            <h3 className="mt-3 text-xl font-semibold text-ink">
              Odak Zamanı
            </h3>
            <p className="mt-1 text-base font-medium text-[#4F4A68]">
              08:00 - 10:00
            </p>
            <p className="mt-3 text-sm font-normal text-[#4F4A68]">
              Derin çalışma ve proje ilerletme.
            </p>
            <div className="mt-5 grid grid-cols-2 gap-3">
              <Button>
                <Play size={20} fill="currentColor" /> Başla
              </Button>
              <Button variant="secondary">
                <Clock3 size={20} /> Ertele
              </Button>
            </div>
          </div>
        </Card>

        <Card className="p-5" padding="none">
          <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
            <CalendarDays size={21} className="text-primary" /> Bugünkü Görevler
          </h2>
          <div className="mt-4 divide-y divide-border">
            {todayTasks.map((task) => {
              const Icon = taskIcons[task.icon as keyof typeof taskIcons];

              return (
                <div key={task.title} className="flex items-center gap-3 py-3">
                  <span className="h-5 w-5 rounded-md border-2 border-primary/60" />
                  <span
                    className={`grid h-10 w-10 place-items-center rounded-2xl ${
                      accentMap[task.accent as keyof typeof accentMap]
                    }`}
                  >
                    <Icon size={21} />
                  </span>
                  <span>
                    <span className="block font-semibold text-ink">
                      {task.title}
                    </span>
                    <span className="text-sm font-normal text-[#4F4A68]">
                      {task.time}
                    </span>
                  </span>
                </div>
              );
            })}
          </div>
          <a className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-primary">
            Tüm görevleri görüntüle <ArrowRight size={19} />
          </a>
        </Card>

        <div className="grid gap-4">
          <Card className="p-5" padding="none">
            <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
              <Sparkles size={21} className="text-primary" /> AI Yorumu
            </h2>
            <div className="mt-4 flex items-center gap-4 rounded-[18px] bg-hero-lilac p-4">
              <RobotMascot small className="h-14 w-14 shrink-0" />
              <p className="flex-1 text-sm font-normal leading-6 text-[#4F4A68]">
                Planın biraz yoğun görünüyor. Önce kısa bir görevle başlaman
                seni daha rahat akışa sokabilir.
              </p>
              <Quote size={30} className="text-primary/25" />
            </div>
            <a className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-primary">
              Tüm önerileri gör <ArrowRight size={19} />
            </a>
          </Card>

          <Card className="p-5" padding="none">
            <h2 className="text-base font-semibold text-ink">Günlük Akışın</h2>
            <div className="mt-4 grid grid-cols-7 gap-2 text-center">
              {["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"].map(
                (day, index) => (
                  <div key={day} className="space-y-2">
                    <p className="text-xs font-medium text-[#77718E]">{day}</p>
                    <span
                      className={`mx-auto grid h-7 w-7 place-items-center rounded-full text-sm font-bold ${
                        index < 3
                          ? "bg-primary text-white"
                          : index === 3
                            ? "border-[5px] border-primary bg-white text-primary"
                            : "bg-[#E4E4EC] text-transparent"
                      }`}
                    >
                      {index < 3 ? <Check size={17} /> : ""}
                    </span>
                  </div>
                ),
              )}
            </div>
            <p className="mt-3 text-sm font-medium text-[#4F4A68]">
              Harika gidiyorsun! İstikrar devam ediyor. 💜
            </p>
          </Card>
        </div>
      </section>

      <Card
        variant="panel"
        className="relative overflow-hidden px-5 py-4"
        padding="none"
      >
        <div className="relative z-10 flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-4">
            <span className="grid h-14 w-14 place-items-center rounded-full bg-lilac text-primary">
              <Heart size={28} fill="currentColor" />
            </span>
            <div>
              <h2 className="text-lg font-semibold text-ink">
                Kendine iyi bakmayı unutma
              </h2>
              <p className="mt-1 text-sm font-normal text-[#4F4A68]">
                Kısa bir nefes, gününü hafifletir.
              </p>
            </div>
          </div>
          <Button variant="secondary">
            <Wind size={22} /> 3 dk nefes molası
          </Button>
        </div>
        <AssetImage
          src={assets.leavesPurple}
          alt="Lila yaprak dekorasyonu"
          className="absolute bottom-0 right-0 h-32 w-64 rounded-none opacity-75"
          imageClassName="object-cover"
        />
      </Card>
    </main>
  );
}
