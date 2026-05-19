"use client";

import { useState } from "react";
import {
  Activity,
  BarChart3,
  BellOff,
  Bot,
  CalendarDays,
  Check,
  CheckSquare,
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
import { useLocalStorage } from "@/lib/use-local-storage";
import {
  AppTask,
  createInitialTasks,
  createTaskId,
  getTodayDateKey,
  normalizeTask,
  priorityLabel,
  scopeLabel,
  sortTasksByTime,
  taskColorAccent,
  taskStorageKey,
  TaskFormValues,
} from "@/lib/task-data";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { TaskFormModal } from "@/components/tasks/TaskFormModal";

const quickPrompts = [
  { label: "Günü sadeleştir", icon: ListTodo, text: "Bugünümü sadeleştir." },
  { label: "1 görev seç", icon: CheckSquare, text: "Bugün sadece 1 görev seç." },
  { label: "Nefes molası", icon: Leaf, text: "Kısa bir nefes molası başlat." },
];

const moodOptions = ["İyi", "Yorgun", "Dağınık", "Motivasyonsuz"];

type ChatMessage = {
  role: "user" | "assistant";
  text: string;
  time: string;
};

const getTime = () =>
  new Intl.DateTimeFormat("tr-TR", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date());

const initialMessages: ChatMessage[] = [
  {
    role: "assistant",
    text: "Bugün için tek hedef: sıradaki küçük adımı seç ve ilerlet.",
    time: "09:00",
  },
];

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
  const [tasks, setTasks] = useLocalStorage<AppTask[]>(taskStorageKey, createInitialTasks(todayKey));
  const [assistantDraft, setAssistantDraft] = useLocalStorage("gorev-takip:companion:draft", "");
  const [assistantMessages, setAssistantMessages] = useLocalStorage<ChatMessage[]>(
    "gorev-takip:companion:messages",
    initialMessages,
  );
  const [selectedMood, setSelectedMood] = useLocalStorage("gorev-takip:today:selected-mood", "İyi");
  const [breathingStarted, setBreathingStarted] = useLocalStorage(
    "gorev-takip:today:breathing-started",
    false,
  );
  const [notificationsMuted, setNotificationsMuted] = useLocalStorage(
    "gorev-takip:today:notifications-muted",
    false,
  );
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);

  const normalizedTasks = tasks.map(normalizeTask);
  const todayTasks = sortTasksByTime(normalizedTasks.filter((task) => task.dueDate === todayKey));
  const completedCount = todayTasks.filter((task) => task.status === "done").length;
  const remainingCount = Math.max(todayTasks.length - completedCount, 0);
  const completionRate = todayTasks.length ? Math.round((completedCount / todayTasks.length) * 100) : 0;
  const energyScore = selectedMood === "Yorgun" ? 58 : selectedMood === "Motivasyonsuz" ? 64 : 72;
  const tempo = remainingCount > completedCount + 2 ? "Yoğun" : "Orta";
  const editingTask = normalizedTasks.find((task) => task.id === editingTaskId) ?? null;
  const latestAssistantMessage =
    assistantMessages[assistantMessages.length - 1]?.text ?? "Bugün için küçük bir adım seç.";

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

  const saveTask = (values: TaskFormValues) => {
    if (editingTask) {
      setTasks((current) =>
        current.map((task) =>
          task.id === editingTask.id
            ? {
                ...task,
                ...values,
                status: values.status ?? task.status,
                completedAt: values.status === "done" ? task.completedAt ?? new Date().toISOString() : undefined,
              }
            : task,
        ),
      );
    } else {
      setTasks((current) => [
        ...current,
        {
          ...values,
          id: createTaskId(),
          status: values.status ?? "todo",
          createdAt: new Date().toISOString(),
        },
      ]);
    }

    closeModal();
  };

  const toggleTask = (taskId: string) => {
    setTasks((current) =>
      current.map((task) =>
        task.id === taskId
          ? {
              ...task,
              status: task.status === "done" ? "todo" : "done",
              completedAt: task.status === "done" ? undefined : new Date().toISOString(),
            }
          : task,
      ),
    );
  };

  const deleteTask = (taskId: string) => {
    setTasks((current) => current.filter((task) => task.id !== taskId));
  };

  const sendAssistantMessage = (text = assistantDraft) => {
    const cleanText = text.trim();

    if (!cleanText) {
      return;
    }

    setAssistantMessages((current) => [
      ...current,
      { role: "user", text: cleanText, time: getTime() },
      {
        role: "assistant",
        text: "Bunu bugünün akışına not aldım. Şimdi en küçük uygulanabilir adımı seç.",
        time: getTime(),
      },
    ]);
    setAssistantDraft("");
  };

  return (
    <main className="space-y-5">
      <section className="flex max-w-[920px] flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[34px] font-semibold leading-tight tracking-normal text-ink">
            Günaydın Ahmed
          </h1>
          <p className="mt-1.5 text-base font-normal text-[#4F4A68]">
            Bugününü birlikte sadeleştirelim.
          </p>
        </div>
        <Button size="lg" className="w-full shrink-0 sm:w-auto" onClick={openCreateModal}>
          <Plus size={20} /> Görev ekle
        </Button>
      </section>

      <section className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px] 2xl:grid-cols-[minmax(0,1fr)_390px]">
        <div className="space-y-5">
          <Card className="p-5" padding="none">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <h2 className="flex items-center gap-2.5 text-lg font-semibold text-ink">
                  <Bot size={22} className="text-primary" /> Gün Arkadaşım
                </h2>
                <p className="mt-1 text-sm font-normal text-[#4F4A68]">
                  Bugünkü kararları küçült, sıradaki adımı netleştir.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {moodOptions.map((mood) => (
                  <button
                    key={mood}
                    type="button"
                    onClick={() => setSelectedMood(mood)}
                    className={`h-8 rounded-full border px-3 text-xs font-semibold transition ${
                      selectedMood === mood
                        ? "border-primary bg-primary-soft text-white shadow-button"
                        : "border-border bg-white text-[#53607C] hover:border-primary/30 hover:text-primary"
                    }`}
                  >
                    {mood}
                  </button>
                ))}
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
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-[14px] border border-border bg-white text-sm font-semibold text-ink transition hover:border-primary/30 hover:text-primary"
                  >
                    <Icon size={18} className="text-primary" />
                    {item.label}
                  </button>
                );
              })}
            </div>

            <div className="mt-4 h-[255px] overflow-y-auto rounded-[20px] bg-hero-lilac p-4">
              <div className="space-y-3">
                {assistantMessages.slice(-4).map((message, index) => (
                  <div
                    key={`${message.time}-${message.role}-${index}`}
                    className={`flex items-end gap-2 ${message.role === "user" ? "justify-end" : "justify-start"}`}
                  >
                    {message.role === "assistant" ? (
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white text-primary shadow-soft">
                        <Bot size={17} />
                      </span>
                    ) : null}
                    <div
                      className={`max-w-[76%] rounded-[18px] px-4 py-3 text-sm font-medium leading-6 ${
                        message.role === "user"
                          ? "bg-primary-soft text-white shadow-button"
                          : "border border-border bg-white text-[#4F4A68] shadow-soft"
                      }`}
                    >
                      <p>{message.text}</p>
                      <span
                        className={
                          message.role === "user"
                            ? "mt-1 block text-[11px] text-white/75"
                            : "mt-1 block text-[11px] text-[#98A0B9]"
                        }
                      >
                        {message.time}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-3 flex h-11 items-center gap-2 rounded-[16px] border border-border bg-white px-3 shadow-soft">
              <MessageCircle size={18} className="shrink-0 text-[#7780A0]" />
              <input
                value={assistantDraft}
                onChange={(event) => setAssistantDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    sendAssistantMessage();
                  }
                }}
                placeholder="Bugün ne yapayım?"
                className="min-w-0 flex-1 bg-transparent text-sm font-medium outline-none placeholder:text-[#98A0B9]"
              />
              <button
                type="button"
                onClick={() => sendAssistantMessage()}
                aria-label="Mesaj gönder"
                className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary-soft text-white shadow-button transition hover:-translate-y-0.5"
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
              {todayTasks.length > 0 ? (
                todayTasks.map((task) => {
                  const completed = task.status === "done";

                  return (
                    <div key={task.id} className="group flex items-start gap-3 py-3 sm:items-center">
                      <button
                        type="button"
                        onClick={() => toggleTask(task.id)}
                        aria-label={`${task.title} tamamlandı olarak işaretle`}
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
                    className="mt-3 grid h-24 w-24 place-items-center rounded-full"
                    style={{
                      background: `conic-gradient(#6D4AFF 0deg ${completionRate * 3.6}deg, #E5DDF8 ${completionRate * 3.6}deg 360deg)`,
                    }}
                  >
                    <div className="grid h-[72px] w-[72px] place-items-center rounded-full bg-white text-2xl font-semibold text-ink">
                      %{completionRate}
                    </div>
                  </div>
                </div>
                <div className="grid place-items-center p-4 text-center">
                  <Flame size={25} className="text-primary" fill="currentColor" />
                  <strong className="mt-2 block text-2xl font-semibold text-primary">4 gün</strong>
                  <p className="mt-1 text-xs font-medium text-[#4F4A68]">seri devam ediyor</p>
                </div>
              </div>
              <div className="grid grid-cols-2 border-t border-border bg-lilac/45">
                <div className="flex items-center gap-3 border-r border-border p-3">
                  <span className="grid h-10 w-10 place-items-center rounded-full bg-white text-primary">
                    <Activity size={20} />
                  </span>
                  <div>
                    <strong className="text-sm font-semibold text-ink">{completedCount}/{todayTasks.length || 0}</strong>
                    <p className="text-xs font-medium text-[#4F4A68]">görev tamamlandı</p>
                  </div>
                </div>
                <div className="flex items-center gap-3 p-3">
                  <span className="grid h-10 w-10 place-items-center rounded-full bg-white text-primary">
                    <ListTodo size={20} />
                  </span>
                  <div>
                    <strong className="text-sm font-semibold text-ink">Kalan</strong>
                    <p className="text-xs font-medium text-[#4F4A68]">{remainingCount} görev</p>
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
              <Sparkles size={21} className="text-primary" /> Enerji Durumu
            </h2>
            <div className="mt-4 rounded-[16px] border border-border bg-white p-3">
              <div className="grid grid-cols-3 gap-2 text-center">
                <div>
                  <p className="text-[11px] font-medium text-[#77718E]">Enerji Skoru</p>
                  <strong className="mt-1 block text-xl font-semibold text-primary">%{energyScore}</strong>
                </div>
                <div className="border-x border-border px-2">
                  <p className="text-[11px] font-medium text-[#77718E]">En iyi pencere</p>
                  <strong className="mt-1 block text-sm font-semibold text-primary">10:30 - 12:00</strong>
                </div>
                <div>
                  <p className="text-[11px] font-medium text-[#77718E]">Ruh hali</p>
                  <strong className="mt-1 block text-sm font-semibold text-ink">{selectedMood}</strong>
                </div>
              </div>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-lilac">
                <div className="h-full rounded-full bg-primary-soft" style={{ width: `${energyScore}%` }} />
              </div>
            </div>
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

          <Card className="p-5" padding="none">
            <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink">
              <Bot size={21} className="text-primary" /> AI günlük özet
            </h2>
            <p className="mt-4 text-sm font-medium leading-6 text-[#4F4A68]">
              {completedCount > 0
                ? `${completedCount} görevi tamamladın. Şimdi kalan işleri küçük ve net adımlara bölelim.`
                : latestAssistantMessage}
            </p>
            <div className="mt-4 rounded-[16px] bg-hero-lilac p-4 text-sm font-medium leading-6 text-[#4F4A68]">
              <span className="mb-1 block font-semibold text-ink">Öneri</span>
              Öğleden sonra kısa bir mola verip enerjini tazelemen günü daha hafif kapatmanı sağlar.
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
        onSubmit={saveTask}
      />
    </main>
  );
}
