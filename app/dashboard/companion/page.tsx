import {
  ArrowRight,
  Bot,
  CalendarDays,
  CheckSquare,
  Heart,
  Leaf,
  ListTodo,
  Mail,
  MessageCircle,
  Moon,
  Paperclip,
  Send,
  Smile,
  Sparkles,
  Star,
} from "lucide-react";
import { miniPlan } from "@/lib/mock-data";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { RobotMascot } from "@/components/mascot/RobotMascot";

const moodItems = [
  { label: "Harika", color: "text-success", icon: Smile },
  { label: "İyi", color: "text-warning", icon: Smile },
  { label: "Orta", color: "text-helper", icon: Smile },
  { label: "Zor", color: "text-[#A855F7]", icon: Smile },
];

export default function CompanionPage() {
  return (
    <main className="space-y-5">
      <section>
        <h1 className="text-[34px] font-semibold leading-tight text-ink">Gün Arkadaşım</h1>
        <p className="mt-1.5 text-base font-normal text-[#4F4A68]">
          Konuş, planla, rahatla.
        </p>
      </section>

      <Card variant="panel" className="overflow-hidden p-6 xl:p-8" padding="none">
        <div className="grid gap-6 lg:grid-cols-[1fr_240px] lg:items-center xl:grid-cols-[1fr_280px]">
          <div>
            <h2 className="text-2xl font-semibold text-ink">
              Bugün nasıl gidiyor?
            </h2>
            <p className="mt-3 text-base font-normal text-[#4F4A68]">
              Ben buradayım, dinliyorum. 😊
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Button variant="secondary">
                <Leaf size={19} /> Bugün bana yol göster
              </Button>
              <Button variant="secondary">
                <CalendarDays size={19} /> Birlikte plan yap
              </Button>
              <Button variant="secondary">
                <Star size={19} /> Motive et
              </Button>
              <Button variant="secondary">
                <MessageCircle size={19} /> Sadece konuşmak istiyorum
              </Button>
            </div>
          </div>
          <RobotMascot className="mx-auto" />
        </div>
      </Card>

      <section className="grid gap-5 xl:grid-cols-[1.35fr_0.95fr]">
        <Card className="min-h-[500px] p-5" padding="none">
          <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
            <MessageCircle size={21} className="text-primary" /> Gün Arkadaşınla
            Sohbet
          </h2>

          <div className="mt-8 space-y-6">
            <div className="ml-auto flex max-w-[420px] items-end justify-end gap-3">
              <div>
                <p className="mb-2 text-right text-sm font-semibold text-[#52607F]">
                  10:41
                </p>
                <div className="rounded-2xl bg-lilac px-5 py-3 text-sm font-medium text-ink">
                  Bugün biraz dağınığım.
                </div>
              </div>
              <span className="grid h-11 w-11 place-items-center rounded-full bg-primary-soft font-bold text-white shadow-button">
                A
              </span>
            </div>

            <div className="flex max-w-[680px] items-start gap-4">
              <RobotMascot small className="h-14 w-14 shrink-0" />
              <div>
                <p className="mb-2 text-sm font-semibold text-[#52607F]">
                  10:42
                </p>
                <div className="rounded-[22px] border border-border bg-white p-4 shadow-soft">
                  <p className="text-sm font-normal leading-6 text-[#4F4A68]">
                    Olabilir, hepimizin böyle günleri olur. Küçük adımlarla
                    toparlayabiliriz. 💜
                    <br />
                    İşte bugün için sana iyi gelecek 3 basit adım:
                  </p>
                  <div className="mt-4 overflow-hidden rounded-[18px] border border-border">
                    {miniPlan.map((item, index) => (
                      <div
                        key={item}
                        className="flex items-center gap-3 border-b border-border px-4 py-3 last:border-b-0"
                      >
                        <span className="grid h-8 w-8 place-items-center rounded-full bg-primary-soft text-sm font-bold text-white">
                          {index + 1}
                        </span>
                        <span className="flex-1 text-sm font-medium text-ink">{item}</span>
                        {index === 0 ? (
                          <Mail size={22} className="text-primary" />
                        ) : index === 1 ? (
                          <CalendarDays size={22} className="text-primary" />
                        ) : (
                          <Leaf size={22} className="text-primary" />
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-8 flex h-12 items-center gap-3 rounded-[18px] border border-border bg-white px-4 shadow-soft">
            <Paperclip size={20} className="text-[#7780A0]" />
            <input
              placeholder="Bir şey yaz..."
              className="min-w-0 flex-1 bg-transparent text-sm font-medium outline-none placeholder:text-[#98A0B9]"
            />
            <button className="grid h-10 w-10 place-items-center rounded-full bg-primary-soft text-white shadow-button">
              <Send size={19} fill="currentColor" />
            </button>
          </div>
          <p className="mt-4 text-sm font-normal text-[#77718E]">
            Gün Arkadaşın her zaman yanında. 💜
          </p>
        </Card>

        <div className="space-y-4">
          <Card className="p-5" padding="none">
            <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
              <Heart size={21} className="text-primary" /> Bugünkü Ruh Hali
            </h2>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-4">
              {moodItems.map((mood) => {
                const Icon = mood.icon;

                return (
                  <button
                    key={mood.label}
                    className="grid place-items-center rounded-[18px] border border-border bg-white p-4 text-sm font-medium text-ink transition hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-soft"
                  >
                    <Icon size={28} className={mood.color} />
                    <span className="mt-2">{mood.label}</span>
                  </button>
                );
              })}
            </div>
          </Card>

          <Card className="p-5" padding="none">
            <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
              <Sparkles size={21} className="text-primary" /> AI&apos;den Hızlı Yardım
            </h2>
            <div className="mt-4 grid grid-cols-2 gap-3">
              {[
                { label: "Günü sadeleştir", icon: ListTodo },
                { label: "1 görev seç", icon: CheckSquare },
                { label: "Nefes molası", icon: Leaf },
                { label: "Akşam değerlendirmesi", icon: Moon },
              ].map((item) => {
                const Icon = item.icon;

                return (
                  <button
                    key={item.label}
                    className="inline-flex h-11 items-center justify-center gap-2 rounded-[14px] border border-border bg-white text-sm font-medium text-ink transition hover:border-primary/30 hover:text-primary"
                  >
                    <Icon size={20} className="text-primary" />
                    {item.label}
                  </button>
                );
              })}
            </div>
          </Card>

          <Card className="p-5" padding="none">
            <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
              <Bot size={21} className="text-primary" /> Bugün için mini plan
            </h2>
            <div className="mt-4 space-y-2">
              {miniPlan.map((item, index) => (
                <div
                  key={item}
                  className="flex items-center gap-3 rounded-[14px] border border-border px-4 py-2.5"
                >
                  <span className="h-5 w-5 rounded-md border-2 border-primary/70" />
                  <span className="flex-1 text-sm font-medium text-ink">{item}</span>
                  {index === 0 ? (
                    <Mail size={21} className="text-primary" />
                  ) : index === 1 ? (
                    <CalendarDays size={21} className="text-primary" />
                  ) : (
                    <Leaf size={21} className="text-primary" />
                  )}
                </div>
              ))}
            </div>
            <a className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-primary">
              Tüm planı görüntüle <ArrowRight size={19} />
            </a>
          </Card>
        </div>
      </section>
    </main>
  );
}
