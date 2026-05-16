"use client";

import {
  ArrowRight,
  Bot,
  CalendarDays,
  Check,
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
import { useLocalStorage } from "@/lib/use-local-storage";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { RobotMascot } from "@/components/mascot/RobotMascot";

// Ruh hali seçenekleri: sağ panelde seçilebilir durum kartları.
const moodItems = [
  { label: "Harika", color: "text-success", icon: Smile },
  { label: "İyi", color: "text-warning", icon: Smile },
  { label: "Orta", color: "text-helper", icon: Smile },
  { label: "Zor", color: "text-[#A855F7]", icon: Smile },
];

// Hızlı promptlar: input alanına hazır mesaj basar.
const quickPrompts = [
  { label: "Günü sadeleştir", icon: ListTodo, text: "Bugünümü sadeleştir." },
  { label: "1 görev seç", icon: CheckSquare, text: "Bugün sadece 1 görev seç." },
  { label: "Nefes molası", icon: Leaf, text: "Kısa bir nefes molası başlat." },
  { label: "Akşam değerlendirmesi", icon: Moon, text: "Akşam için kısa değerlendirme hazırla." },
];

type ChatMessage = {
  role: "user" | "assistant";
  text: string;
  time: string;
};

// Mesaj zamanı: yeni demo sohbet mesajlarında yerel saat gösterir.
const getTime = () =>
  new Intl.DateTimeFormat("tr-TR", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date());

const initialMessages: ChatMessage[] = [
  { role: "user", text: "Bugün biraz dağınığım.", time: "10:41" },
  {
    role: "assistant",
    text: "Olabilir, hepimizin böyle günleri olur. Küçük adımlarla toparlayabiliriz. İşte bugün için sana iyi gelecek 3 basit adım:",
    time: "10:42",
  },
];

export default function CompanionPage() {
  // Sohbet ve mini plan state'i: backend olmadan anlık demo deneyimi sağlar.
  const [selectedMood, setSelectedMood] = useLocalStorage(
    "gorev-takip:companion:selected-mood",
    "Orta",
  );
  const [inputValue, setInputValue] = useLocalStorage(
    "gorev-takip:companion:draft",
    "",
  );
  const [checkedPlan, setCheckedPlan] = useLocalStorage<string[]>(
    "gorev-takip:companion:checked-plan",
    [],
  );
  const [messages, setMessages] = useLocalStorage<ChatMessage[]>(
    "gorev-takip:companion:messages",
    initialMessages,
  );

  // Mesaj gönderimi: kullanıcı mesajı ve basit bot cevabını listeye ekler.
  const sendMessage = (text = inputValue) => {
    const cleanText = text.trim();

    if (!cleanText) {
      return;
    }

    setMessages((current) => [
      ...current,
      { role: "user", text: cleanText, time: getTime() },
      {
        role: "assistant",
        text: "Bunu not aldım. Şimdi en küçük sonraki adımı seçip planını hafifletebiliriz.",
        time: getTime(),
      },
    ]);
    setInputValue("");
  };

  // Mini plan checkbox davranışı.
  const togglePlanItem = (item: string) => {
    setCheckedPlan((current) =>
      current.includes(item)
        ? current.filter((planItem) => planItem !== item)
        : [...current, item],
    );
  };

  return (
    <main className="space-y-5">
      <section>
        <h1 className="text-[34px] font-semibold leading-tight text-ink">Gün Arkadaşım</h1>
        <p className="mt-1.5 text-base font-normal text-[#4F4A68]">
          Konuş, planla, rahatla.
        </p>
      </section>

      {/* Üst yardım paneli: hızlı niyet butonları inputu hazırlar. */}
      <Card variant="panel" className="overflow-hidden p-6 xl:p-8" padding="none">
        <div className="grid gap-6 lg:grid-cols-[1fr_240px] lg:items-center xl:grid-cols-[1fr_280px]">
          <div>
            <h2 className="text-2xl font-semibold text-ink">
              Bugün nasıl gidiyor?
            </h2>
            <p className="mt-3 text-base font-normal text-[#4F4A68]">
              {selectedMood === "Zor"
                ? "Tamam, bugün akışı daha küçük adımlara bölelim."
                : "Ben buradayım, dinliyorum. 😊"}
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Button variant="secondary" onClick={() => setInputValue("Bugün bana yol göster.")}>
                <Leaf size={19} /> Bugün bana yol göster
              </Button>
              <Button variant="secondary" onClick={() => setInputValue("Birlikte plan yapalım.")}>
                <CalendarDays size={19} /> Birlikte plan yap
              </Button>
              <Button variant="secondary" onClick={() => setInputValue("Beni motive et.")}>
                <Star size={19} /> Motive et
              </Button>
              <Button variant="secondary" onClick={() => setInputValue("Sadece konuşmak istiyorum.")}>
                <MessageCircle size={19} /> Sadece konuşmak istiyorum
              </Button>
            </div>
          </div>
          <RobotMascot className="mx-auto" />
        </div>
      </Card>

      <section className="grid gap-5 xl:grid-cols-[1.35fr_0.95fr]">
        {/* Sohbet kartı: mesaj listesi, input ve gönderme aksiyonu. */}
        <Card className="flex h-[70vh] min-h-[500px] max-h-[720px] flex-col p-5" padding="none">
          <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
            <MessageCircle size={21} className="text-primary" /> Gün Arkadaşınla
            Sohbet
          </h2>

          <div className="theme-scrollbar mt-6 min-h-0 flex-1 space-y-6 overflow-y-auto pr-2">
            {messages.map((message, index) =>
              message.role === "user" ? (
                <div
                  key={`${message.role}-${index}`}
                  className="ml-auto flex max-w-[420px] items-end justify-end gap-3"
                >
                  <div>
                    <p className="mb-2 text-right text-sm font-semibold text-[#52607F]">
                      {message.time}
                    </p>
                    <div className="rounded-2xl bg-lilac px-5 py-3 text-sm font-medium text-ink">
                      {message.text}
                    </div>
                  </div>
                  <span className="grid h-11 w-11 place-items-center rounded-full bg-primary-soft font-bold text-white shadow-button">
                    A
                  </span>
                </div>
              ) : (
                <div
                  key={`${message.role}-${index}`}
                  className="flex max-w-[680px] items-start gap-4"
                >
                  <RobotMascot small className="h-14 w-14 shrink-0" />
                  <div>
                    <p className="mb-2 text-sm font-semibold text-[#52607F]">
                      {message.time}
                    </p>
                    <div className="rounded-[22px] border border-border bg-white p-4 shadow-soft">
                      <p className="text-sm font-normal leading-6 text-[#4F4A68]">
                        {message.text}
                      </p>
                      {index === 1 ? (
                        <div className="mt-4 overflow-hidden rounded-[18px] border border-border">
                          {miniPlan.map((item, planIndex) => (
                            <button
                              key={item}
                              type="button"
                              onClick={() => togglePlanItem(item)}
                              className="flex w-full items-center gap-3 border-b border-border px-4 py-3 text-left last:border-b-0"
                            >
                              <span
                                className={`grid h-8 w-8 place-items-center rounded-full text-sm font-bold ${
                                  checkedPlan.includes(item)
                                    ? "bg-success text-white"
                                    : "bg-primary-soft text-white"
                                }`}
                              >
                                {checkedPlan.includes(item) ? <Check size={17} /> : planIndex + 1}
                              </span>
                              <span className="flex-1 text-sm font-medium text-ink">{item}</span>
                              {planIndex === 0 ? (
                                <Mail size={22} className="text-primary" />
                              ) : planIndex === 1 ? (
                                <CalendarDays size={22} className="text-primary" />
                              ) : (
                                <Leaf size={22} className="text-primary" />
                              )}
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  </div>
                </div>
              ),
            )}
          </div>

          <div className="mt-5 flex h-12 shrink-0 items-center gap-3 rounded-[18px] border border-border bg-white px-4 shadow-soft">
            <Paperclip size={20} className="text-[#7780A0]" />
            <input
              value={inputValue}
              onChange={(event) => setInputValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  sendMessage();
                }
              }}
              placeholder="Bir şey yaz..."
              className="min-w-0 flex-1 bg-transparent text-sm font-medium outline-none placeholder:text-[#98A0B9]"
            />
            <button
              type="button"
              onClick={() => sendMessage()}
              className="grid h-10 w-10 place-items-center rounded-full bg-primary-soft text-white shadow-button transition hover:-translate-y-0.5"
            >
              <Send size={19} fill="currentColor" />
            </button>
          </div>
          <p className="mt-4 shrink-0 text-sm font-normal text-[#77718E]">
            {checkedPlan.length > 0
              ? `${checkedPlan.length} mini adım işaretlendi.`
              : "Gün Arkadaşın her zaman yanında. 💜"}
          </p>
        </Card>

        {/* Sağ yan panel: ruh hali, hızlı yardım ve mini plan. */}
        <div className="space-y-4">
          <Card className="p-5" padding="none">
            <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
              <Heart size={21} className="text-primary" /> Bugünkü Ruh Hali
            </h2>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-4">
              {moodItems.map((mood) => {
                const Icon = mood.icon;
                const active = selectedMood === mood.label;

                return (
                  <button
                    key={mood.label}
                    type="button"
                    onClick={() => setSelectedMood(mood.label)}
                    className={`grid place-items-center rounded-[18px] border p-4 text-sm font-medium transition hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-soft ${
                      active
                        ? "border-primary/35 bg-lilac text-primary"
                        : "border-border bg-white text-ink"
                    }`}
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
              {quickPrompts.map((item) => {
                const Icon = item.icon;

                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => setInputValue(item.text)}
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
                <button
                  key={item}
                  type="button"
                  onClick={() => togglePlanItem(item)}
                  className="flex w-full items-center gap-3 rounded-[14px] border border-border px-4 py-2.5 text-left transition hover:border-primary/30"
                >
                  <span
                    className={`grid h-5 w-5 place-items-center rounded-md border-2 ${
                      checkedPlan.includes(item)
                        ? "border-primary bg-primary text-white"
                        : "border-primary/70"
                    }`}
                  >
                    {checkedPlan.includes(item) ? <Check size={13} /> : null}
                  </span>
                  <span className="flex-1 text-sm font-medium text-ink">{item}</span>
                  {index === 0 ? (
                    <Mail size={21} className="text-primary" />
                  ) : index === 1 ? (
                    <CalendarDays size={21} className="text-primary" />
                  ) : (
                    <Leaf size={21} className="text-primary" />
                  )}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setInputValue("Mini planın tamamını detaylandır.")}
              className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-primary"
            >
              Tüm planı görüntüle <ArrowRight size={19} />
            </button>
          </Card>
        </div>
      </section>
    </main>
  );
}
