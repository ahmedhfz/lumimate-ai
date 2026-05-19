import {
  ArrowRight,
  BookOpen,
  Check,
  Circle,
  Droplets,
  Flame,
  Gift,
  Leaf,
  Medal,
  Sparkles,
  Star,
  Zap,
} from "lucide-react";
import Link from "next/link";
import { assets } from "@/lib/assets";
import { habitStreaks, streakDays } from "@/lib/mock-data";
import { Card } from "@/components/ui/Card";
import { Progress } from "@/components/ui/Progress";
import { AssetImage } from "@/components/ui/AssetImage";
import { RobotMascot } from "@/components/mascot/RobotMascot";

// Alışkanlık ikonları: accent anahtarına göre ikon seçer.
const habitIcons = {
  green: Leaf,
  blue: Droplets,
  orange: Zap,
  purple: BookOpen,
};

export default function StreakPage() {
  return (
    <main className="space-y-5">
      <section>
        <h1 className="text-[34px] font-semibold leading-tight text-ink">Streak</h1>
        <p className="mt-1.5 text-base font-normal text-[#4F4A68]">
          Devamlılığını sakin ama güçlü şekilde koru.
        </p>
      </section>

      {/* Streak özeti ve son 10 gün takvimi. */}
      <section className="grid gap-5 xl:grid-cols-[0.78fr_1.55fr]">
        <Card
          variant="panel"
          className="grid min-h-[220px] place-items-center gap-4 p-5 text-center sm:grid-cols-[0.9fr_1fr] sm:text-left xl:p-6"
          padding="none"
        >
          <AssetImage
            src={assets.streakFlame}
            alt="Streak alev görseli"
            className="mx-auto h-32 w-32 max-w-none bg-transparent sm:h-40 sm:w-40 xl:h-44 xl:w-44"
            imageClassName="object-contain p-1"
            fallback={
              <div className="grid h-36 w-36 place-items-center rounded-full bg-gradient-to-br from-[#D8C2FF] to-primary text-white shadow-button">
                <Flame size={68} fill="currentColor" />
              </div>
            }
          />
          <div className="text-center">
            <div className="text-5xl font-semibold text-primary xl:text-[56px]">12</div>
            <h2 className="mt-2 text-2xl font-semibold text-ink">
              Günlük Seri
            </h2>
            <span className="mt-4 inline-flex items-center gap-2 rounded-full border border-border bg-white px-5 py-2.5 text-sm font-medium text-ink shadow-soft">
              <Check size={19} className="text-success" /> Harika!
            </span>
          </div>
        </Card>

        <Card className="p-5 xl:p-6" padding="none">
          <h2 className="text-lg font-semibold text-ink">Son 10 Gün</h2>
          <div className="mt-5 overflow-x-auto pb-1">
            <div className="grid min-w-[460px] grid-cols-[repeat(10,minmax(0,1fr))] gap-1.5 sm:min-w-[620px] sm:gap-2">
              {streakDays.map((day) => {
                const [weekday, date, month] = day.label.split(" ");
                const stateClass =
                  day.state === "done"
                    ? "bg-primary text-white"
                    : day.state === "partial"
                      ? "bg-warning text-white"
                      : "bg-[#C9C7D5] text-white";

                return (
                  <div
                    key={day.label}
                    className={`rounded-2xl border p-2 text-center sm:p-3 ${
                      day.today
                        ? "border-primary/25 bg-lilac"
                        : "border-border/85 bg-white/55"
                    }`}
                  >
                    <p className="text-[11px] font-medium leading-5 text-[#77718E]">
                      {weekday}
                      <span className="block">{date}</span>
                      <span className="block">{month}</span>
                    </p>
                    <span
                      className={`mx-auto mt-3 grid h-8 w-8 place-items-center rounded-full ${stateClass}`}
                    >
                      {day.state === "missed" ? (
                        <span className="text-lg">×</span>
                      ) : (
                        <Check size={20} />
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="mt-5 flex flex-wrap gap-6 text-sm font-medium text-[#4F4A68]">
            <span className="inline-flex items-center gap-2">
              <Circle size={15} fill="#6D4AFF" className="text-primary" />
              Tamamlandı
            </span>
            <span className="inline-flex items-center gap-2">
              <Circle size={15} fill="#F6A23A" className="text-warning" />
              Kısmi
            </span>
            <span className="inline-flex items-center gap-2">
              <Circle size={15} fill="#C9C7D5" className="text-[#C9C7D5]" />
              Kaçırıldı
            </span>
          </div>
        </Card>
      </section>

      {/* XP, ödül ve alışkanlık seri kartları. */}
      <section className="grid gap-5 xl:grid-cols-3">
        <Card className="p-5" padding="none">
          <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
            <Sparkles size={21} className="text-primary" /> XP İlerlemesi
          </h2>
          <div className="mt-5 grid gap-5 sm:grid-cols-[170px_1fr] sm:items-center">
            <div
              className="mx-auto grid h-36 w-36 place-items-center rounded-full sm:h-40 sm:w-40"
              style={{
                background:
                  "conic-gradient(#6D4AFF 0deg 244deg, #E5DDF8 244deg 360deg)",
              }}
            >
              <div className="grid h-28 w-28 place-items-center rounded-full bg-white text-center sm:h-32 sm:w-32">
                <div>
                  <p className="text-sm font-medium text-[#77718E]">Seviye</p>
                  <strong className="block text-4xl font-semibold text-ink">
                    7
                  </strong>
                </div>
              </div>
            </div>
            <div>
              <p className="text-sm font-medium text-[#77718E]">Bu seviyedeki XP</p>
              <p className="mt-2 text-xl font-semibold text-ink">
                <span className="text-primary">1.360</span> / 2.000
              </p>
              <Progress value={68} className="mt-4" />
              <div className="mt-4 rounded-[18px] border border-border bg-lilac/70 p-3 text-sm font-medium text-primary">
                Sonraki seviye: 8
                <br />
                640 XP kaldı
              </div>
            </div>
          </div>
        </Card>

        <Card className="p-5" padding="none">
          <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
            <Gift size={21} className="text-primary" /> Sonraki Ödül
          </h2>
          <div className="mt-5 grid gap-4 text-center sm:grid-cols-[112px_1fr] sm:items-center sm:gap-5 sm:text-left">
            <AssetImage
              src={assets.rewardPlanMaster}
              alt="Plan Ustası ödül rozeti"
              className="mx-auto h-24 w-24 bg-transparent sm:h-28 sm:w-28"
              fallback={
                <div className="grid h-24 w-24 place-items-center rounded-[24px] bg-primary-soft text-white shadow-button">
                  <Medal size={50} />
                </div>
              }
            />
            <div>
              <h3 className="text-xl font-semibold text-ink">Plan Ustası</h3>
              <p className="mt-2 text-sm font-normal leading-6 text-[#4F4A68]">
                15 gün üst üste planlarını tamamla.
              </p>
              <p className="mt-4 text-xl font-semibold text-primary">
                3 / 15 gün
              </p>
              <Progress value={20} className="mt-3" />
            </div>
          </div>
          <span className="mt-5 inline-flex rounded-xl bg-lilac px-4 py-2.5 text-sm font-semibold text-primary">
            <Star size={18} className="mr-2 text-warning" /> +250 XP
          </span>
        </Card>

        <Card className="p-5" padding="none">
          <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
            <Circle size={20} className="text-primary" /> Alışkanlık Serilerin
          </h2>
          <div className="mt-4 overflow-hidden rounded-[18px] border border-border">
            {habitStreaks.map((habit) => {
              const Icon = habitIcons[habit.accent as keyof typeof habitIcons];

              return (
                <div
                  key={habit.title}
                  className="flex items-center gap-3 border-b border-border px-3 py-3 last:border-b-0 sm:px-4"
                >
                  <span className="grid h-9 w-9 place-items-center rounded-xl bg-lilac text-primary">
                    <Icon size={21} />
                  </span>
                  <span className="min-w-0 flex-1 text-sm font-medium text-ink">
                    {habit.title}
                  </span>
                  <span className="shrink-0 text-sm font-semibold text-primary">
                    {habit.days} gün 🔥
                  </span>
                </div>
              );
            })}
          </div>
          <Link
            href="/dashboard/streak"
            className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-primary"
          >
            Tüm alışkanlıkları gör <ArrowRight size={19} />
          </Link>
        </Card>
      </section>

      {/* Motivasyon paneli: görsel arka plan ve günlük öneri. */}
      <Card variant="panel" className="relative overflow-hidden p-0" padding="none">
        <AssetImage
          src={assets.landscapePurple}
          alt="Lila manzara"
          className="absolute inset-0 h-full w-full rounded-card opacity-80"
          imageClassName="object-cover"
        />
        <div className="relative z-10 grid gap-4 p-4 sm:p-6 lg:grid-cols-[1fr_300px_120px] lg:items-center">
          <div>
            <h2 className="max-w-[620px] text-2xl font-semibold leading-tight text-ink">
              Disiplin, motivasyonun bittiği yerde devam eder. 💜
            </h2>
            <p className="mt-2 text-base font-normal text-[#4F4A68]">
              Küçük adımlar, büyük dönüşümler getirir.
            </p>
          </div>
          <div className="rounded-[22px] border border-border bg-white/86 p-5 shadow-card backdrop-blur">
            <h3 className="flex items-center gap-2 font-semibold text-ink">
              <Sparkles size={21} className="text-primary" /> Bugün için öneri
            </h3>
            <p className="mt-3 text-sm font-normal leading-6 text-[#4F4A68]">
              Küçük bir adım atmak istiyorsan, 5 dakikalık bir planlama yap.
              Gününü netleştirmen yeterli. 💜
            </p>
          </div>
          <RobotMascot small className="mx-auto hidden sm:grid" />
        </div>
      </Card>
    </main>
  );
}
