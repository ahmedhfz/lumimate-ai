"use client";

import Link from "next/link";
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
import { useLocalStorage } from "@/lib/use-local-storage";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { AssetImage } from "@/components/ui/AssetImage";
import { RobotMascot } from "@/components/mascot/RobotMascot";

// Ruh hali seçenekleri: üst panelde seçilebilir chip olarak kullanılır.
const moodItems = [
  { label: "İyiyim", icon: Smile, color: "text-success" },
  { label: "Yorgunum", icon: Smile, color: "text-warning" },
  { label: "Plansızım", icon: Zap, color: "text-helper" },
  { label: "Motivasyonsuzum", icon: Smile, color: "text-[#A855F7]" },
];

// Görev ikon eşlemesi: mock-data içindeki icon anahtarlarını lucide ikonlarına bağlar.
const taskIcons = {
  mail: Mail,
  chart: Zap,
  book: BookOpen,
};

// Görev renkleri: görev tiplerine göre küçük ikon arka planları.
const accentMap = {
  blue: "bg-blue-100 text-helper",
  green: "bg-green-100 text-success",
  purple: "bg-lilac text-primary",
};

export default function TodayPage() {
  // Bugün sayfası etkileşim state'leri: demo seviyesinde local tutulur.
  const [selectedMood, setSelectedMood] = useLocalStorage(
    "gorev-takip:today:selected-mood",
    "İyiyim",
  );
  const [message, setMessage] = useLocalStorage(
    "gorev-takip:today:message",
    "Bugün seni yormadan ilerletecek sade bir plan hazırlayabilirim.",
  );
  const [focusState, setFocusState] = useLocalStorage<
    "idle" | "started" | "delayed"
  >(
    "gorev-takip:today:focus-state",
    "idle",
  );
  const [completedTasks, setCompletedTasks] = useLocalStorage<string[]>(
    "gorev-takip:today:completed-tasks",
    [],
  );
  const [breathingStarted, setBreathingStarted] = useLocalStorage(
    "gorev-takip:today:breathing-started",
    false,
  );

  // Görev checkbox davranışı: aynı görev tekrar tıklanınca tamamlanma geri alınır.
  const toggleTask = (title: string) => {
    setCompletedTasks((current) =>
      current.includes(title)
        ? current.filter((task) => task !== title)
        : [...current, title],
    );
  };

  // Odak kartı mesajı: başla/ertele aksiyonuna göre değişir.
  const focusMessage =
    focusState === "started"
      ? "Odak zamanı başladı. İlk 25 dakikayı bölmeden ilerlet."
      : focusState === "delayed"
        ? "Odak zamanı 30 dakika ertelendi. Takvim akışına not düştüm."
        : "Derin çalışma ve proje ilerletme.";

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

      {/* Ruh hali ve hızlı aksiyon paneli. */}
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
                const active = selectedMood === mood.label;

                return (
                  <button
                    key={mood.label}
                    type="button"
                    onClick={() => {
                      setSelectedMood(mood.label);
                      setMessage(`${mood.label} moduna göre akışı hafiflettim.`);
                    }}
                    className={`inline-flex h-12 items-center gap-2.5 rounded-full border px-5 text-sm font-semibold shadow-soft transition hover:-translate-y-0.5 hover:border-primary/30 ${
                      active
                        ? "border-primary/35 bg-lilac text-primary"
                        : "border-border bg-white text-ink"
                    }`}
                  >
                    <Icon size={21} className={mood.color} />
                    {mood.label}
                  </button>
                );
              })}
            </div>
            <div className="my-5 h-px bg-border" />
            <p className="text-base font-normal text-[#4F4A68]">{message}</p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Button
                size="lg"
                onClick={() =>
                  setMessage("Bugün için odak, e-posta ve kısa mola sırasını öne aldım.")
                }
              >
                <CalendarDays size={20} /> Bugünü planla
              </Button>
              <Button
                variant="secondary"
                size="lg"
                onClick={() =>
                  setMessage(
                    "Küçük bir başlangıç yeterli. İlk adımı tamamlayınca ritim gelecek.",
                  )
                }
              >
                <Heart size={20} /> Beni motive et
              </Button>
              <Button
                variant="secondary"
                size="lg"
                onClick={() => {
                  setCompletedTasks([todayTasks[0].title]);
                  setMessage("Bugün için sadece ilk görevi seçtim: E-posta yanıtla.");
                }}
              >
                <CheckCircle2 size={20} /> Sadece 1 görev seç
              </Button>
            </div>
          </div>
          <RobotMascot className="mx-auto" />
        </div>
      </Card>

      {/* Ana günlük aksiyonlar: odak bloğu, görevler ve AI yorumu. */}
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
              {focusMessage}
            </p>
            <div className="mt-5 grid grid-cols-2 gap-3">
              <Button onClick={() => setFocusState("started")}>
                <Play size={20} fill="currentColor" />
                {focusState === "started" ? "Başladı" : "Başla"}
              </Button>
              <Button
                variant="secondary"
                onClick={() => setFocusState("delayed")}
              >
                <Clock3 size={20} />
                {focusState === "delayed" ? "Ertelendi" : "Ertele"}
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
              const completed = completedTasks.includes(task.title);

              return (
                <button
                  key={task.title}
                  type="button"
                  onClick={() => toggleTask(task.title)}
                  className="flex w-full items-center gap-3 py-3 text-left transition hover:text-primary"
                >
                  <span
                    className={`grid h-5 w-5 place-items-center rounded-md border-2 ${
                      completed
                        ? "border-primary bg-primary text-white"
                        : "border-primary/60"
                    }`}
                  >
                    {completed ? <Check size={14} /> : null}
                  </span>
                  <span
                    className={`grid h-10 w-10 place-items-center rounded-2xl ${
                      accentMap[task.accent as keyof typeof accentMap]
                    }`}
                  >
                    <Icon size={21} />
                  </span>
                  <span className="min-w-0">
                    <span
                      className={`block font-semibold ${
                        completed ? "text-muted line-through" : "text-ink"
                      }`}
                    >
                      {task.title}
                    </span>
                    <span className="text-sm font-normal text-[#4F4A68]">
                      {task.time}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          <Link
            href="/dashboard/plan"
            className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-primary"
          >
            Tüm görevleri görüntüle <ArrowRight size={19} />
          </Link>
        </Card>

        <div className="grid gap-4">
          <Card className="p-5" padding="none">
            <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
              <Sparkles size={21} className="text-primary" /> AI Yorumu
            </h2>
            <div className="mt-4 flex items-center gap-4 rounded-[18px] bg-hero-lilac p-4">
              <RobotMascot small className="h-14 w-14 shrink-0" />
              <p className="flex-1 text-sm font-normal leading-6 text-[#4F4A68]">
                {completedTasks.length > 0
                  ? `${completedTasks.length} görev tamamlandı. Kalanları küçük adımlara bölelim.`
                  : "Planın biraz yoğun görünüyor. Önce kısa bir görevle başlaman seni daha rahat akışa sokabilir."}
              </p>
              <Quote size={30} className="text-primary/25" />
            </div>
            <Link
              href="/dashboard/suggestions"
              className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-primary"
            >
              Tüm önerileri gör <ArrowRight size={19} />
            </Link>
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

      {/* Nefes molası kartı: kısa bakım aksiyonu için feedback verir. */}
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
                {breathingStarted
                  ? "Nefes molası başladı. Omuzlarını gevşet ve yavaşça nefes al."
                  : "Kısa bir nefes, gününü hafifletir."}
              </p>
            </div>
          </div>
          <Button
            variant={breathingStarted ? "soft" : "secondary"}
            onClick={() => setBreathingStarted((value) => !value)}
          >
            <Wind size={22} />
            {breathingStarted ? "Mola başladı" : "3 dk nefes molası"}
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
