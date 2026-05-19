"use client";

import {
  ArrowRight,
  BarChart3,
  CalendarDays,
  Check,
  Dumbbell,
  GraduationCap,
  MoreVertical,
  Sparkles,
  Star,
  SunMedium,
  Target,
  Zap,
} from "lucide-react";
import { assets } from "@/lib/assets";
import { suggestions } from "@/lib/mock-data";
import { useLocalStorage } from "@/lib/use-local-storage";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Progress } from "@/components/ui/Progress";
import { AssetImage } from "@/components/ui/AssetImage";
import { RobotMascot } from "@/components/mascot/RobotMascot";

// Gün özeti metrikleri: öneri ekranındaki kısa progress kartları.
const summaryItems = [
  { label: "İş Yükü", value: 78, icon: CalendarDays, color: "text-primary bg-lilac" },
  { label: "Enerji Seviyesi", value: 72, icon: Zap, color: "text-success bg-green-100" },
  { label: "Denge Skoru", value: 64, icon: Target, color: "text-helper bg-blue-100" },
];

// Öğrenilenler: kullanıcının alışkanlıklarına dair demo içgörüler.
const learned = [
  {
    title: "Sabahları Daha Üretkensin",
    text: "08:00 - 12:00 arası tamamladığın görevlerde başarı oranın daha yüksek.",
    icon: SunMedium,
    color: "text-primary bg-lilac",
  },
  {
    title: "Küçük Tamamlamalar Motive Ediyor",
    text: "Kısa süreli görevleri tamamladığında motivasyonun belirgin şekilde artıyor.",
    icon: Check,
    color: "text-success bg-green-100",
  },
  {
    title: "Akşamları Enerji Düşüyor",
    text: "20:00 sonrası enerjin düşüyor. Hafif işler planlamak daha iyi olabilir.",
    icon: BarChart3,
    color: "text-warning bg-orange-100",
  },
  {
    title: "Cuma Günleri Daha Başarılısın",
    text: "Cuma günleri tamamladığın görev sayısı diğer günlere göre daha yüksek.",
    icon: Star,
    color: "text-helper bg-blue-100",
  },
];

// Öneri kartı renk ve ikon eşlemesi.
const accentMap = {
  purple: {
    icon: Sparkles,
    iconClass: "bg-lilac text-primary",
    button: "bg-lilac text-primary",
  },
  green: {
    icon: SunMedium,
    iconClass: "bg-green-100 text-success",
    button: "bg-green-100 text-success",
  },
  orange: {
    icon: Dumbbell,
    iconClass: "bg-orange-100 text-warning",
    button: "bg-orange-100 text-warning",
  },
};

export default function SuggestionsPage() {
  // Öneri etkileşim state'i: uygulandı/açıklama/gözden geçirme durumları.
  const [reviewStarted, setReviewStarted] = useLocalStorage(
    "gorev-takip:suggestions:review-started",
    false,
  );
  const [openReason, setOpenReason] = useLocalStorage(
    "gorev-takip:suggestions:open-reason",
    false,
  );
  const [appliedSuggestions, setAppliedSuggestions] = useLocalStorage<string[]>(
    "gorev-takip:suggestions:applied",
    [],
  );

  // Öneriyi uygulama: aynı kart tekrar tıklanınca durum geri alınır.
  const toggleSuggestion = (title: string) => {
    setAppliedSuggestions((current) =>
      current.includes(title)
        ? current.filter((item) => item !== title)
        : [...current, title],
    );
  };

  return (
    <main className="space-y-5">
      <section>
        <h1 className="text-[34px] font-semibold leading-tight text-ink">Öneriler</h1>
        <p className="mt-1.5 text-base font-normal text-[#4F4A68]">
          {appliedSuggestions.length > 0
            ? `${appliedSuggestions.length} öneri bugünün akışına uygulandı.`
            : "Bugününü hafifletmek için akıllı yönlendirmeler."}
        </p>
      </section>

      {/* Ana öneri paneli ve gün özeti. */}
      <section className="grid gap-5 xl:grid-cols-[1.35fr_0.78fr]">
        <Card variant="panel" className="overflow-hidden p-4 sm:p-6 xl:p-7" padding="none">
          <div className="grid gap-6 lg:grid-cols-[1fr_280px] lg:items-center xl:grid-cols-[1fr_320px]">
            <div>
              <span className="grid h-12 w-12 place-items-center rounded-2xl bg-lilac text-primary">
                <Star size={25} />
              </span>
              <h2 className="mt-5 max-w-[640px] text-2xl font-semibold leading-tight text-ink">
                Bugünkü planın biraz yoğun görünüyor.
              </h2>
              <p className="mt-4 max-w-[620px] text-base font-normal leading-7 text-[#4F4A68]">
                {reviewStarted
                  ? "Görev gözden geçirme modu açık. Önceliği düşük işleri sonraya alabilirsin."
                  : "Planındaki 1 görevi başka bir güne almanı öneriyoruz. Böylece daha dengeli ve odaklı bir gün geçirebilirsin."}
              </p>
              {openReason ? (
                <div className="mt-4 rounded-[18px] border border-primary/15 bg-white/80 p-4 text-sm font-medium leading-6 text-[#4F4A68] shadow-soft">
                  Gün içinde odak blokları ve idari işler üst üste geliyor. Bir
                  görevi ertelemek odak dengesini yükseltir.
                </div>
              ) : null}
              <div className="mt-5 grid gap-3 sm:flex sm:flex-wrap sm:items-center sm:gap-4">
                <Button className="w-full sm:w-auto" onClick={() => setReviewStarted((value) => !value)}>
                  <CalendarDays size={19} />
                  {reviewStarted ? "Gözden geçiriliyor" : "Görevleri gözden geçir"}
                </Button>
                <button
                  type="button"
                  onClick={() => setOpenReason((value) => !value)}
                  className="inline-flex items-center justify-center gap-2 text-sm font-semibold text-primary sm:justify-start"
                >
                  {openReason ? "Açıklamayı kapat" : "Neden öneriliyor?"}
                  <ArrowRight size={19} />
                </button>
              </div>
            </div>
            <div className="relative hidden min-h-[190px] sm:block">
              <AssetImage
                src={assets.calendarCheck}
                alt="3D takvim ve check illüstrasyonu"
                className="absolute left-0 top-0 h-44 w-44 bg-transparent xl:h-48 xl:w-48"
                fallback={
                  <div className="grid h-40 w-40 place-items-center rounded-[28px] bg-white text-primary shadow-card">
                    <CalendarDays size={64} />
                  </div>
                }
              />
              <RobotMascot className="absolute bottom-0 right-0 h-32 w-36 xl:h-36 xl:w-40" />
            </div>
          </div>
        </Card>

        <Card className="p-5" padding="none">
          <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
            <BarChart3 size={21} className="text-primary" /> Günün Özeti
          </h2>
          <div className="mt-5 space-y-5">
            {summaryItems.map((item) => {
              const Icon = item.icon;

              return (
                <div key={item.label} className="flex items-start gap-3 sm:items-center sm:gap-4">
                  <span
                    className={`grid h-12 w-12 place-items-center rounded-full ${item.color}`}
                  >
                    <Icon size={24} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="mb-2 flex items-center justify-between">
                      <div>
                        <h3 className="text-sm font-semibold text-ink">{item.label}</h3>
                        <p className="text-xs font-normal text-[#77718E]">
                          Bugünkü tahmini seviyen.
                        </p>
                      </div>
                      <span className="text-sm font-semibold text-primary">
                        %{item.value}
                      </span>
                    </div>
                    <Progress value={item.value} />
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      </section>

      {/* Uygulanabilir öneri kartları. */}
      <section className="grid gap-5 xl:grid-cols-3">
        {suggestions.map((suggestion) => {
          const style = accentMap[suggestion.accent as keyof typeof accentMap];
          const Icon = style.icon;
          const applied = appliedSuggestions.includes(suggestion.title);

          return (
            <Card
              key={suggestion.title}
              className={`p-5 ${applied ? "border-primary/25 bg-lilac/40" : ""}`}
              padding="none"
            >
              <div className="flex items-start gap-3 sm:gap-4">
                <span
                  className={`grid h-12 w-12 shrink-0 place-items-center rounded-full sm:h-14 sm:w-14 ${style.iconClass}`}
                >
                  <Icon size={28} />
                </span>
                <div className="flex-1">
                  <div className="flex items-start justify-between gap-3">
                    <h2 className="text-lg font-semibold text-ink">
                      {suggestion.title}
                    </h2>
                    <MoreVertical size={21} className="hidden text-[#8B92AD] sm:block" />
                  </div>
                  <p className="mt-1.5 text-sm font-normal leading-6 text-[#4F4A68]">
                    {suggestion.description}
                  </p>
                </div>
              </div>
              <div className="mt-5 space-y-2.5">
                {suggestion.checks.map((check) => (
                  <p
                    key={check}
                    className="flex items-start gap-3 text-sm font-medium text-[#4F4A68]"
                  >
                    <span className="grid h-5 w-5 place-items-center rounded-full bg-primary text-white">
                      <Check size={14} />
                    </span>
                    {check}
                  </p>
                ))}
              </div>
              <button
                type="button"
                onClick={() => toggleSuggestion(suggestion.title)}
                className={`mt-5 flex h-11 w-full items-center justify-center gap-3 rounded-[14px] text-sm font-semibold transition hover:-translate-y-0.5 ${
                  applied ? "bg-primary-soft text-white shadow-button" : style.button
                }`}
              >
                {applied ? "Uygulandı" : "Öneriyi uygula"}
                {applied ? <Check size={20} /> : <ArrowRight size={20} />}
              </button>
            </Card>
          );
        })}
      </section>

      {/* Öğrenilenler paneli: davranış içgörülerini listeler. */}
      <Card variant="panel" className="relative overflow-hidden p-5" padding="none">
        <div className="relative z-10">
          <h2 className="flex items-center gap-2.5 text-xl font-semibold text-ink">
            <GraduationCap size={24} className="text-primary" /> Senden
            Öğrenilenler
          </h2>
          <p className="mt-1.5 text-sm font-normal text-[#4F4A68]">
            Alışkanlıklarına ve verilerine göre senin hakkında öğrendiklerimiz.
          </p>
          <div className="mt-4 grid gap-3 xl:grid-cols-4">
            {learned.map((item) => {
              const Icon = item.icon;

              return (
                <div
                  key={item.title}
                  className="flex items-start gap-3 rounded-[18px] border border-border bg-white p-3 shadow-soft sm:items-center sm:p-4"
                >
                  <span
                    className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl ${item.color}`}
                  >
                    <Icon size={22} />
                  </span>
                  <div>
                    <h3 className="text-sm font-semibold text-ink">{item.title}</h3>
                    <p className="mt-1 text-xs font-normal leading-5 text-[#4F4A68]">
                      {item.text}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        <AssetImage
          src={assets.leavesPurple}
          alt="Lila yaprak dekorasyonu"
          className="absolute bottom-0 right-0 hidden h-32 w-60 rounded-none opacity-60 sm:block"
          imageClassName="object-cover"
        />
      </Card>
    </main>
  );
}
