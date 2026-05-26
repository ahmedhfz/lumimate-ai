"use client";

import { type CSSProperties, useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  BarChart3,
  BellOff,
  Bot,
  CalendarDays,
  Check,
  Edit3,
  Flame,
  Heart,
  Leaf,
  ListTodo,
  Mail,
  MessageCircle,
  Plus,
  Send,
  Sparkles,
  Timer,
  Trash2,
  Wind,
  Zap,
} from "lucide-react";
import { AppTask, TaskFormValues, getTodayDateKey, priorityLabel, scopeLabel, sortTasksByTime, taskColorAccent } from "@/lib/task-data";
import { useDashboardProfile, useDashboardTasks } from "@/lib/use-dashboard-data";
import { useAnimatedNumber } from "@/lib/use-animated-number";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { TaskFormModal } from "@/components/tasks/TaskFormModal";

const quickPrompts = [
  { label: "Günü sadeleştir", icon: ListTodo, text: "Bugünümü sadeleştir." },
  { label: "1 görev seç", icon: Check, text: "Bugün sadece 1 görev seç." },
  { label: "Nefes molası", icon: Leaf, text: "Kısa bir nefes molası başlat." },
];

const initialAssistantText = "Bugün için tek hedef: sıradaki küçük adımı seç ve ilerlet.";
const SUMMARY_PROGRESS_ANIMATION_MS = 2200;

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  animate?: boolean;
};

type ChatHistoryResponse = {
  messages?: {
    id: string;
    role: "user" | "assistant";
    content: string;
    createdAt: string;
  }[];
  error?: string;
};

function renderInlineFormatting(text: string) {
  const parts = [];
  let cursor = 0;
  let index = 0;

  while (cursor < text.length) {
    const boldStart = text.indexOf("**", cursor);

    if (boldStart === -1) {
      parts.push(text.slice(cursor));
      break;
    }

    if (boldStart > cursor) {
      parts.push(text.slice(cursor, boldStart));
    }

    const boldEnd = text.indexOf("**", boldStart + 2);
    const boldText = boldEnd === -1 ? text.slice(boldStart + 2) : text.slice(boldStart + 2, boldEnd);

    if (boldText) {
      parts.push(
        <strong key={`bold-${index}`} className="font-semibold text-ink">
          {boldText}
        </strong>,
      );
      index += 1;
    }

    cursor = boldEnd === -1 ? text.length : boldEnd + 2;
  }

  return parts;
}

function MessageText({ content, cursor = false }: { content: string; cursor?: boolean }) {
  const lines = content.split("\n");

  return (
    <span className="block whitespace-pre-wrap break-words">
      {lines.map((line, index) => (
        <span key={`${line}-${index}`} className={index > 0 ? "mt-1.5 block" : "block"}>
          {renderInlineFormatting(line)}
        </span>
      ))}
      {cursor ? <span className="ml-0.5 inline-block h-4 w-1 translate-y-0.5 animate-pulse rounded-full bg-primary" /> : null}
    </span>
  );
}

function TypewriterMessage({
  content,
  onDone,
  onTick,
}: {
  content: string;
  onDone: () => void;
  onTick: () => void;
}) {
  const [visibleText, setVisibleText] = useState("");

  useEffect(() => {
    setVisibleText("");
    let index = 0;

    const intervalId = window.setInterval(() => {
      index += 1;
      setVisibleText(content.slice(0, index));
      onTick();

      if (index >= content.length) {
        window.clearInterval(intervalId);
        onDone();
      }
    }, 16);

    return () => window.clearInterval(intervalId);
  }, [content, onDone, onTick]);

  return <MessageText content={visibleText} cursor={visibleText.length < content.length} />;
}

function TaskIcon({ task }: { task: AppTask }) {
  return (
    <span
      className={`grid h-10 w-10 shrink-0 place-items-center rounded-2xl ${
        taskColorAccent[task.color] ?? "bg-lilac text-primary"
      }`}
    >
      {task.scope === "health" ? <Heart size={21} /> : task.category === "İş" ? <Mail size={21} /> : <Zap size={21} />}
    </span>
  );
}

export default function TodayPage() {
  const todayKey = getTodayDateKey();
  const profile = useDashboardProfile();
  const { tasks, loading, error, saveTask, toggleTask, deleteTask } = useDashboardTasks();
  const [assistantDraft, setAssistantDraft] = useState("");
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([
    { id: "initial-assistant-message", role: "assistant", content: initialAssistantText },
  ]);
  const [assistantLoading, setAssistantLoading] = useState(false);
  const [assistantError, setAssistantError] = useState("");
  const chatScrollRef = useRef<HTMLDivElement>(null);
  const [breathingStarted, setBreathingStarted] = useState(false);
  const [notificationsMuted, setNotificationsMuted] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);

  const todayTasks = sortTasksByTime(tasks.filter((task) => task.dueDate === todayKey));
  const completedCount = todayTasks.filter((task) => task.status === "done").length;
  const remainingCount = Math.max(todayTasks.length - completedCount, 0);
  const completionRate = todayTasks.length ? Math.round((completedCount / todayTasks.length) * 100) : 0;
  const animatedCompletionRate = useAnimatedNumber(completionRate, {
    duration: SUMMARY_PROGRESS_ANIMATION_MS,
    easing: "easeInOut",
  });
  const animatedCompletedCount = useAnimatedNumber(completedCount, {
    duration: SUMMARY_PROGRESS_ANIMATION_MS,
    easing: "easeInOut",
  });
  const animatedRemainingCount = useAnimatedNumber(remainingCount, {
    duration: SUMMARY_PROGRESS_ANIMATION_MS,
    easing: "easeInOut",
  });
  const animatedTotalTasks = useAnimatedNumber(todayTasks.length, {
    duration: SUMMARY_PROGRESS_ANIMATION_MS,
    easing: "easeInOut",
  });
  const tempo = remainingCount > completedCount + 2 ? "Yoğun" : remainingCount === 0 ? "Sakin" : "Orta";
  const editingTask = tasks.find((task) => task.id === editingTaskId) ?? null;
  const displayName = profile?.displayName ?? "Kullanıcı";
  const firstName = displayName.split(" ")[0] || displayName;
  const displayedCompletionRate = Math.round(animatedCompletionRate);
  const displayedCompletedCount = Math.round(animatedCompletedCount);
  const displayedRemainingCount = Math.round(animatedRemainingCount);
  const displayedTotalTasks = Math.round(animatedTotalTasks);
  const summaryProgressStyle = {
    "--summary-progress-angle": `${animatedCompletionRate * 3.6}deg`,
  } as CSSProperties;

  const scrollChatToBottom = useCallback(() => {
    const chatScroll = chatScrollRef.current;
    if (!chatScroll) return;

    window.requestAnimationFrame(() => {
      chatScroll.scrollTop = chatScroll.scrollHeight;
    });
  }, []);

  useEffect(() => {
    scrollChatToBottom();
  }, [assistantLoading, chatMessages, scrollChatToBottom]);

  const finishMessageAnimation = useCallback((messageId: string) => {
    setChatMessages((messages) =>
      messages.map((message) => message.id === messageId ? { ...message, animate: false } : message),
    );
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    async function loadTodayChatHistory() {
      try {
        const response = await fetch("/api/ai/chat", { signal: controller.signal });
        const data = (await response.json().catch(() => ({}))) as ChatHistoryResponse;

        if (!response.ok) {
          throw new Error(data.error || "Sohbet geçmişi yüklenemedi.");
        }

        const messages = (data.messages ?? []).filter(
          (message): message is NonNullable<ChatHistoryResponse["messages"]>[number] =>
            message.role === "user" || message.role === "assistant",
        );

        if (!messages.length) return;

        setChatMessages((currentMessages) =>
          currentMessages.length === 1 && currentMessages[0]?.id === "initial-assistant-message"
            ? messages.map((message) => ({
                id: message.id,
                role: message.role,
                content: message.content,
              }))
            : currentMessages,
        );
      } catch (historyError) {
        if (historyError instanceof DOMException && historyError.name === "AbortError") return;

        console.error("[today/chat] history load failed", historyError);
        setAssistantError("Sohbet geçmişi yüklenemedi.");
      }
    }

    loadTodayChatHistory();

    return () => controller.abort();
  }, []);

  const openCreateModal = () => {
    setEditingTaskId(null);
    setModalOpen(true);
  };

  const openEditModal = (task: AppTask) => {
    setEditingTaskId(task.id);
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
    setEditingTaskId(null);
  };

  const handleSaveTask = async (values: TaskFormValues) => {
    await saveTask(values, editingTask?.id);
    closeModal();
  };

  const sendAssistantMessage = async (text = assistantDraft) => {
    const cleanText = text.trim();
    if (!cleanText || assistantLoading) return;

    setAssistantError("");
    setAssistantDraft("");
    setAssistantLoading(true);
    setChatMessages((messages) => [
      ...messages,
      { id: `user-${Date.now()}`, role: "user", content: cleanText },
    ]);

    try {
      const response = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: cleanText }),
      });
      const data = (await response.json().catch(() => ({}))) as { reply?: string; error?: string };

      if (!response.ok || !data.reply) {
        throw new Error(data.error || "AI cevabı alınamadı.");
      }

      setChatMessages((messages) => [
        ...messages,
        { id: `assistant-${Date.now()}`, role: "assistant", content: data.reply ?? "", animate: true },
      ]);
    } catch (sendError) {
      setAssistantError(sendError instanceof Error ? sendError.message : "AI cevabı alınamadı.");
    } finally {
      setAssistantLoading(false);
    }
  };

  return (
    <main className="space-y-5">
      <section className="flex max-w-[760px] flex-col gap-3 sm:items-start">
        <div>
          <h1 className="text-[34px] font-semibold leading-tight tracking-normal text-ink">
            Günaydın {firstName}
          </h1>
          <p className="mt-1.5 text-base font-normal text-[#4F4A68]">
            Bugünün görevleri Supabase verilerinden geliyor.
          </p>
        </div>
        <Button size="lg" className="w-full shrink-0 sm:w-auto" onClick={openCreateModal}>
          <Plus size={20} /> Görev ekle
        </Button>
      </section>

      {error ? (
        <Card className="border-rose/20 bg-pink-50 p-4 text-sm font-semibold text-rose" padding="none">
          {error}
        </Card>
      ) : null}

      <section className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px] 2xl:grid-cols-[minmax(0,1fr)_390px]">
        <div className="space-y-5">
          <Card className="p-5" padding="none">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <h2 className="flex items-center gap-2.5 text-lg font-semibold text-ink">
                  <Bot size={22} className="text-primary" /> Gün Arkadaşım
                </h2>
                <p className="mt-1 text-sm font-normal text-[#4F4A68]">
                  Bugünün görevlerine göre kısa ve uygulanabilir yönlendirme verir.
                </p>
              </div>
            </div>

            <div className="mt-4 grid gap-2.5 md:grid-cols-3">
              {quickPrompts.map((item) => {
                const Icon = item.icon;

                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => sendAssistantMessage(item.text)}
                    disabled={assistantLoading}
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-[14px] border border-border bg-white text-sm font-semibold text-ink transition hover:border-primary/30 hover:text-primary disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <Icon size={18} className="text-primary" />
                    {item.label}
                  </button>
                );
              })}
            </div>

            <div
              ref={chatScrollRef}
              className="mt-4 h-[360px] overflow-y-auto rounded-[20px] border border-primary/10 bg-hero-lilac p-4"
            >
              <div className="flex flex-col gap-3">
                {chatMessages.map((message) => (
                  <div
                    key={message.id}
                    className={`flex items-start gap-3 ${message.role === "user" ? "justify-end" : ""}`}
                  >
                    {message.role === "assistant" ? (
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white text-primary shadow-soft">
                        <Bot size={17} />
                      </span>
                    ) : null}
                    <div
                      className={`max-w-[88%] rounded-[18px] px-4 py-3 text-sm font-medium leading-6 ${
                        message.role === "user"
                          ? "bg-primary-soft text-white shadow-button"
                          : "bg-white text-[#4F4A68] shadow-soft"
                      }`}
                    >
                      {message.role === "assistant" && message.animate ? (
                        <TypewriterMessage
                          content={message.content}
                          onDone={() => finishMessageAnimation(message.id)}
                          onTick={scrollChatToBottom}
                        />
                      ) : (
                        <MessageText content={message.content} />
                      )}
                    </div>
                  </div>
                ))}
                {assistantLoading ? (
                  <div className="flex items-start gap-3">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white text-primary shadow-soft">
                      <Bot size={17} />
                    </span>
                    <div className="rounded-[18px] bg-white px-4 py-3 text-sm font-semibold text-[#4F4A68] shadow-soft">
                      Düşünüyorum...
                    </div>
                  </div>
                ) : null}
              </div>
            </div>

            {assistantError ? (
              <p className="mt-2 rounded-[14px] bg-pink-50 px-3 py-2 text-xs font-semibold text-rose">
                {assistantError}
              </p>
            ) : null}

            <div className="mt-3 flex h-11 items-center gap-2 rounded-[16px] border border-border bg-white px-3 shadow-soft">
              <MessageCircle size={18} className="shrink-0 text-[#7780A0]" />
              <input
                value={assistantDraft}
                onChange={(event) => setAssistantDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") sendAssistantMessage();
                }}
                placeholder="Bugün ne yapayım?"
                disabled={assistantLoading}
                className="min-w-0 flex-1 bg-transparent text-sm font-medium outline-none placeholder:text-[#98A0B9]"
              />
              <button
                type="button"
                onClick={() => sendAssistantMessage()}
                aria-label="Mesaj gönder"
                disabled={assistantLoading || !assistantDraft.trim()}
                className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary-soft text-white shadow-button transition hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Send size={16} fill="currentColor" />
              </button>
            </div>
          </Card>

          <Card className="p-5" padding="none">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
                <CalendarDays size={21} className="text-primary" /> Bugünkü Görevler
              </h2>
              <Button size="sm" variant="secondary" onClick={openCreateModal}>
                <Plus size={17} /> Ekle
              </Button>
            </div>
            <div className="mt-4 divide-y divide-border">
              {loading ? (
                <div className="rounded-[18px] border border-border bg-white p-4 text-sm font-medium text-[#53607C]">
                  Görevler yükleniyor.
                </div>
              ) : todayTasks.length > 0 ? (
                todayTasks.map((task) => {
                  const completed = task.status === "done";

                  return (
                    <div key={task.id} className="group flex items-start gap-3 py-3 sm:items-center">
                      <button
                        type="button"
                        onClick={() => toggleTask(task)}
                        aria-label={`${task.title} durumunu değiştir`}
                        className={`grid h-5 w-5 shrink-0 place-items-center rounded-md border-2 ${
                          completed ? "border-primary bg-primary text-white" : "border-primary/60"
                        }`}
                      >
                        {completed ? <Check size={14} /> : null}
                      </button>
                      <TaskIcon task={task} />
                      <button
                        type="button"
                        onClick={() => openEditModal(task)}
                        className="min-w-0 flex-1 text-left transition hover:text-primary"
                      >
                        <span className={`block font-semibold ${completed ? "text-muted line-through" : "text-ink"}`}>
                          {task.title}
                        </span>
                        <span className="mt-1 flex flex-wrap gap-1.5 text-xs font-medium text-[#77718E]">
                          <span>{task.startTime} - {task.endTime}</span>
                          <span>• {task.category}</span>
                          <span>• {scopeLabel[task.scope]}</span>
                          <span>• {priorityLabel[task.priority]}</span>
                        </span>
                      </button>
                      <div className="flex shrink-0 flex-col gap-1 sm:flex-row sm:gap-0">
                        <button
                          type="button"
                          onClick={() => openEditModal(task)}
                          aria-label="Görevi düzenle"
                          className="grid h-8 w-8 place-items-center rounded-full text-[#7780A0] transition hover:bg-lilac hover:text-primary sm:h-9 sm:w-9"
                        >
                          <Edit3 size={17} />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteTask(task.id)}
                          aria-label="Görevi sil"
                          className="grid h-8 w-8 place-items-center rounded-full text-[#7780A0] transition hover:bg-pink-50 hover:text-rose sm:h-9 sm:w-9"
                        >
                          <Trash2 size={17} />
                        </button>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="rounded-[18px] border border-dashed border-primary/25 bg-lilac/40 p-4 text-sm font-medium text-[#53607C]">
                  Bugün için görev yok. İlk görevi ekleyerek günü başlat.
                </div>
              )}
            </div>
          </Card>
        </div>

        <aside className="space-y-4">
          <Card className="p-5" padding="none">
            <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
              <BarChart3 size={21} className="text-primary" /> Günün Özeti
            </h2>
            <div className="mt-4 overflow-hidden rounded-[18px] border border-border bg-white">
              <div className="grid grid-cols-2">
                <div className="grid place-items-center border-r border-border p-4 text-center">
                  <p className="text-xs font-medium text-[#77718E]">Tamamlanma</p>
                  <div
                    className="summary-progress-ring summary-progress-ring-live mt-3 grid h-24 w-24 place-items-center rounded-full"
                    style={summaryProgressStyle}
                  >
                    <div className="grid h-[72px] w-[72px] place-items-center rounded-full bg-white text-2xl font-semibold text-ink">
                      %{displayedCompletionRate}
                    </div>
                  </div>
                </div>
                <div className="grid place-items-center p-4 text-center">
                  <Flame size={25} className="text-primary" fill="currentColor" />
                  <strong className="mt-2 block text-2xl font-semibold text-primary transition-colors duration-500">{displayedCompletedCount} görev</strong>
                  <p className="mt-1 text-xs font-medium text-[#4F4A68]">bugün tamamlandı</p>
                </div>
              </div>
              <div className="grid grid-cols-2 border-t border-border bg-lilac/45">
                <div className="flex items-center gap-3 border-r border-border p-3">
                  <span className="grid h-10 w-10 place-items-center rounded-full bg-white text-primary">
                    <Activity size={20} />
                  </span>
                  <div>
                    <strong className="text-sm font-semibold text-ink transition-colors duration-500">{displayedCompletedCount}/{displayedTotalTasks || 0}</strong>
                    <p className="text-xs font-medium text-[#4F4A68]">görev tamamlandı</p>
                  </div>
                </div>
                <div className="flex items-center gap-3 p-3">
                  <span className="grid h-10 w-10 place-items-center rounded-full bg-white text-primary">
                    <ListTodo size={20} />
                  </span>
                  <div>
                    <strong className="text-sm font-semibold text-ink">Kalan</strong>
                    <p className="text-xs font-medium text-[#4F4A68] transition-colors duration-500">{displayedRemainingCount} görev</p>
                  </div>
                </div>
              </div>
              <div className="border-t border-border bg-hero-lilac px-4 py-3 text-center text-sm font-semibold text-[#4F4A68]">
                Bugünkü tempo: <span className="text-primary">{tempo}</span>
              </div>
            </div>
          </Card>

          <Card className="p-5" padding="none">
            <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
              <Sparkles size={21} className="text-primary" /> Hızlı Aksiyonlar
            </h2>
            <div className="mt-3 grid gap-2 sm:grid-cols-3 xl:grid-cols-1 2xl:grid-cols-3">
              <button
                type="button"
                onClick={() => sendAssistantMessage("25 dakikalık çalışma aralığı başlat.")}
                className="flex h-14 items-center justify-center gap-2 rounded-[14px] border border-border bg-white text-xs font-semibold text-ink transition hover:border-primary/30 hover:text-primary"
              >
                <Timer size={19} className="text-primary" /> 25 dk çalışma
              </button>
              <button
                type="button"
                onClick={() => setBreathingStarted((value) => !value)}
                className="flex h-14 items-center justify-center gap-2 rounded-[14px] border border-border bg-white text-xs font-semibold text-ink transition hover:border-primary/30 hover:text-primary"
              >
                <Wind size={19} className="text-primary" /> {breathingStarted ? "Mola başladı" : "2 dk nefes"}
              </button>
              <button
                type="button"
                onClick={() => setNotificationsMuted((value) => !value)}
                className="flex h-14 items-center justify-center gap-2 rounded-[14px] border border-border bg-white text-xs font-semibold text-ink transition hover:border-primary/30 hover:text-primary"
              >
                <BellOff size={19} className="text-primary" /> {notificationsMuted ? "Sessiz" : "Bildirimleri sustur"}
              </button>
            </div>
          </Card>
        </aside>
      </section>

      <TaskFormModal
        open={modalOpen}
        mode={editingTask ? "edit" : "create"}
        task={editingTask}
        defaultDate={todayKey}
        onClose={closeModal}
        onSubmit={handleSaveTask}
      />
    </main>
  );
}
