import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  CalendarDays,
  Check,
  CheckCircle2,
  Eye,
  Heart,
  Lock,
  Mail,
  ShieldCheck,
  Target,
  UserRound,
} from "lucide-react";
import { assets } from "@/lib/assets";
import { Card } from "@/components/ui/Card";
import { Progress } from "@/components/ui/Progress";
import { AssetImage } from "@/components/ui/AssetImage";
import { RobotMascot } from "@/components/mascot/RobotMascot";

const features = [
  {
    title: "Planla",
    text: "Görevlerini ve planlarını kolayca organize et.",
    icon: CheckCircle2,
    color: "text-primary bg-lilac",
  },
  {
    title: "Takip Et",
    text: "Alışkanlıklarını izle, ilerlemeni gör ve istikrarlı ol.",
    icon: BarChart3,
    color: "text-success bg-green-100",
  },
  {
    title: "Hedeflerine Ulaş",
    text: "Küçük adımlarla büyük değişimler yarat.",
    icon: Target,
    color: "text-rose bg-pink-100",
  },
];

export default function LoginPage() {
  return (
    <main className="relative min-h-screen overflow-hidden bg-[#FBFAFF] px-5 py-6 lg:px-6 lg:py-8">
      <div className="pointer-events-none absolute bottom-0 left-0 h-60 w-60 rounded-full bg-lilac blur-3xl" />
      <div className="pointer-events-none absolute right-[8%] top-[8%] h-56 w-56 rounded-full bg-[#EEE7FF] blur-3xl" />

      <div className="mx-auto grid min-h-[calc(100vh-64px)] max-w-[1440px] grid-cols-1 items-center gap-8 xl:grid-cols-[1.05fr_0.9fr]">
        <section className="relative z-10 pl-0 lg:pl-6">
          <Link href="/login" className="mb-9 flex items-center gap-3">
            <span className="grid h-11 w-11 place-items-center rounded-[15px] bg-primary-soft text-white shadow-button">
              <Check size={26} strokeWidth={3} />
            </span>
            <span className="text-2xl font-semibold text-ink">Görev Takip</span>
          </Link>

          <div className="relative grid gap-6 lg:grid-cols-[minmax(0,1fr)_220px] lg:items-start">
            <div>
              <h1 className="max-w-[520px] text-balance text-5xl font-semibold leading-[1.04] text-ink sm:text-[60px]">
                Gününü
                <span className="block text-primary">sadeleştir.</span>
              </h1>
              <p className="mt-5 max-w-[520px] text-lg font-normal leading-8 text-[#4F4A68]">
                Görevlerini planla, alışkanlıklarını takip et, hedeflerine
                odaklan ve gününün akışını tek bir yerde yönet.
              </p>
            </div>

            <RobotMascot className="mx-auto mt-2 hidden lg:grid" />
          </div>

          <div className="mt-7 grid max-w-[720px] gap-4 sm:grid-cols-2">
            {features.map((feature) => {
              const Icon = feature.icon;

              return (
                <div key={feature.title} className="flex items-start gap-4">
                  <span
                    className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl ${feature.color}`}
                  >
                    <Icon size={21} />
                  </span>
                  <span>
                    <span className="block text-base font-semibold text-ink">
                      {feature.title}
                    </span>
                    <span className="mt-1 block text-sm font-normal leading-6 text-[#4F4A68]">
                      {feature.text}
                    </span>
                  </span>
                </div>
              );
            })}
          </div>

          <Card className="mt-6 max-w-[700px] p-5" padding="none">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-xl font-semibold text-ink">
                  Günaydın Ahmed 👋
                </h2>
                <p className="text-sm font-medium text-muted">
                  Bugünü birlikte sadeleştirelim.
                </p>
              </div>
              <span className="inline-flex items-center gap-2 rounded-xl bg-lilac px-3 py-2 text-xs font-bold text-primary">
                <CalendarDays size={15} /> 22 Mayıs 2025, Perşembe
              </span>
            </div>

            <div className="rounded-[18px] border border-border bg-hero-lilac p-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold text-ink">
                    Bugün nasıl hissediyorsun?
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {["İyiyim", "Yorgunum", "Plansızım", "Motivasyonsuzum"].map(
                      (mood) => (
                        <span
                          key={mood}
                          className="rounded-full border border-border bg-white px-3 py-1.5 text-[11px] font-bold text-ink"
                        >
                          {mood}
                        </span>
                      ),
                    )}
                  </div>
                </div>
                <RobotMascot small className="hidden sm:grid" />
              </div>
            </div>

            <div className="mt-4 grid gap-4 md:grid-cols-3">
              <div className="rounded-[18px] border border-border p-4">
                <p className="text-xs font-bold text-muted">
                  Sıradaki En Mantıklı Adım
                </p>
                <p className="mt-2 font-semibold text-ink">Odak Zamanı</p>
                <p className="text-sm text-muted">08:00 - 10:00</p>
                <button className="mt-4 rounded-xl bg-primary-soft px-5 py-2 text-sm font-bold text-white">
                  Başla
                </button>
              </div>
              <div className="rounded-[18px] border border-border p-4">
                <p className="text-xs font-bold text-muted">Bugünkü Görevler</p>
                <div className="mt-3 space-y-2 text-sm font-semibold text-ink">
                  <p>E-posta yanıtla</p>
                  <p>Proje çalışması</p>
                  <p>Kısa mola</p>
                </div>
              </div>
              <div className="rounded-[18px] border border-border p-4">
                <p className="text-xs font-bold text-muted">Rank Sistemi</p>
                <div className="mt-3 flex items-center gap-3">
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary-soft text-lg font-bold text-white">
                    7
                  </span>
                  <div className="flex-1">
                    <p className="text-sm font-bold text-ink">Rank 7 · %68</p>
                    <Progress value={68} />
                  </div>
                  <span className="text-sm font-semibold text-warning">20</span>
                </div>
              </div>
            </div>
          </Card>
        </section>

        <section className="relative z-10">
          <Card className="mx-auto max-w-[560px] px-7 py-8 sm:px-10 sm:py-12">
            <div className="text-center">
              <h2 className="text-2xl font-semibold text-ink">
                Tekrar hoş geldin 👋
              </h2>
              <p className="mt-3 text-base font-normal text-[#4F4A68]">
                Devam etmek için hesabına giriş yap.
              </p>
            </div>

            <form className="mt-8 space-y-4">
              <label className="relative block">
                <Mail
                  size={21}
                  className="absolute left-5 top-1/2 -translate-y-1/2 text-[#7780A0]"
                />
                <input
                  type="email"
                  placeholder="E-posta adresin"
                  className="h-[52px] w-full rounded-[16px] border border-[#DCD6EE] bg-white pl-14 pr-5 text-base font-medium text-ink outline-none transition placeholder:text-[#A3A7BF] focus:border-primary/50"
                />
              </label>

              <label className="relative block">
                <Lock
                  size={21}
                  className="absolute left-5 top-1/2 -translate-y-1/2 text-[#7780A0]"
                />
                <input
                  type="password"
                  placeholder="Şifren"
                  className="h-[52px] w-full rounded-[16px] border border-[#DCD6EE] bg-white pl-14 pr-14 text-base font-medium text-ink outline-none transition placeholder:text-[#A3A7BF] focus:border-primary/50"
                />
                <Eye
                  size={21}
                  className="absolute right-5 top-1/2 -translate-y-1/2 text-[#7780A0]"
                />
              </label>

              <div className="flex items-center justify-between text-sm font-medium">
                <label className="flex items-center gap-3 text-[#52607F]">
                  <span className="grid h-6 w-6 place-items-center rounded-md border-2 border-primary" />
                  Beni hatırla
                </label>
                <Link href="/login" className="text-primary">
                  Şifremi unuttum?
                </Link>
              </div>

              <Link
                href="/dashboard/today"
                className="flex h-[52px] items-center justify-center gap-3 rounded-[16px] bg-primary-soft text-base font-semibold text-white shadow-button transition hover:-translate-y-0.5"
              >
                Giriş Yap <ArrowRight size={22} />
              </Link>
            </form>

            <div className="my-8 grid grid-cols-[1fr_auto_1fr] items-center gap-5 text-sm font-medium text-muted">
              <span className="h-px bg-border" />
              veya
              <span className="h-px bg-border" />
            </div>

            <button className="flex h-[52px] w-full items-center justify-center gap-3 rounded-[16px] border border-border bg-white text-base font-semibold text-ink transition hover:border-primary/30 hover:shadow-soft">
              <span className="text-xl font-bold text-helper">G</span>
              Google ile devam et
            </button>

            <p className="mt-8 text-center text-base text-[#4F4A68]">
              Hesabın yok mu?{" "}
              <Link href="/login" className="font-bold text-primary">
                Hesap oluştur
              </Link>
            </p>
          </Card>

          <div className="mx-auto mt-8 grid max-w-[620px] grid-cols-2 gap-3 text-sm font-medium text-[#4F4A68] sm:grid-cols-4">
            {[
              { label: "Güvenli", text: "Verilerin güvende", icon: ShieldCheck },
              { label: "Kişisel", text: "Sadece sana özel", icon: UserRound },
              { label: "Sade", text: "Odaklan, ilerle", icon: CheckCircle2 },
              { label: "Motivasyonel", text: "Her gün daha iyi", icon: Heart },
            ].map((item) => {
              const Icon = item.icon;

              return (
                <div key={item.label} className="flex items-center gap-3">
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-lilac text-primary">
                    <Icon size={20} />
                  </span>
                  <span>
                    <span className="block font-bold text-ink">{item.label}</span>
                    <span className="text-xs">{item.text}</span>
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      <AssetImage
        src={assets.leavesPurple}
        alt="Lila yaprak dekorasyonu"
        className="pointer-events-none absolute bottom-0 left-0 h-52 w-52 rounded-none opacity-60"
        imageClassName="object-cover"
      />
    </main>
  );
}
