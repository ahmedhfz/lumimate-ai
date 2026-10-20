"use client";

import { type CSSProperties, useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { AppTask, TaskFormValues, getTodayDateKey } from "@/lib/task-data";
import { calculateTaskCompletionSummary, calculateTaskTempo } from "@/lib/features/tasks/calculations";
import { selectTaskById, selectTasksForDate } from "@/lib/features/tasks/selectors";
import { useDashboardDefaultTaskRange, useDashboardProfile, useDashboardTasks } from "@/lib/use-dashboard-data";
import { useAnimatedNumber } from "@/lib/use-animated-number";
import { Card } from "@/components/ui/Card";
import { TaskFormModal } from "@/components/tasks/TaskFormModal";
import { TaskUndoToast } from "@/components/tasks/TaskUndoToast";
import { TodayAssistantCard } from "@/components/dashboard/today/TodayAssistantCard";
import { TodayHero } from "@/components/dashboard/today/TodayHero";
import { TodayNutritionCard } from "@/components/dashboard/today/TodayNutritionCard";
import { TodaySummaryCard } from "@/components/dashboard/today/TodaySummaryCard";
import { TodayTasksCard } from "@/components/dashboard/today/TodayTasksCard";
import type { TodayChatMessage, TodayChatThread } from "@/components/dashboard/today/types";
import { clearFirstTaskSuggestion, readFirstTaskSuggestion } from "@/lib/onboarding/draft";
import { centeredPopupToastVariants } from "@/lib/motion-presets";

const initialAssistantText = "Bugün için tek hedef: sıradaki küçük adımı seç ve ilerlet.";
const SUMMARY_PROGRESS_ANIMATION_MS = 2200;

type TaskFeedback = {
  id: string;
  message: string;
} | null;

type ChatHistoryResponse = {
  threadId?: string | null;
  selectedDate?: string;
  threads?: TodayChatThread[];
  messages?: {
    id: string;
    role: "user" | "assistant";
    content: string;
    createdAt: string;
    memoryAction?: ChatMemoryActionResponse;
  }[];
  error?: string;
};

type ChatMemoryActionResponse = {
  routeType?: string;
  status?: string;
  content?: string | null;
};

type ChatPostResponse = {
  reply?: string;
  threadId?: string;
  thread?: TodayChatThread;
  error?: string;
  memoryAction?: ChatMemoryActionResponse;
};

type ChatThreadCreateResponse = {
  thread?: TodayChatThread;
  error?: string;
};

export default function TodayPage() {
  const todayKey = getTodayDateKey();
  const profile = useDashboardProfile();
  const { tasks, loading, error, saveTask, toggleTask, deleteTask, deletedTask, undoDeleteTask, dismissDeletedTask } = useDashboardTasks();
  useDashboardDefaultTaskRange();
  const [assistantDraft, setAssistantDraft] = useState("");
  const [chatMessages, setChatMessages] = useState<TodayChatMessage[]>([
    { id: "initial-assistant-message", role: "assistant", content: initialAssistantText },
  ]);
  const [chatThreads, setChatThreads] = useState<TodayChatThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [selectedChatDate, setSelectedChatDate] = useState<string>(todayKey);
  const [chatHistoryLoading, setChatHistoryLoading] = useState(false);
  const [assistantLoading, setAssistantLoading] = useState(false);
  const [assistantError, setAssistantError] = useState("");
  const chatScrollRef = useRef<HTMLDivElement>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [initialTaskTitle, setInitialTaskTitle] = useState("");
  const [firstTaskSuggestion, setFirstTaskSuggestion] = useState<string | null>(null);
  const [taskFeedback, setTaskFeedback] = useState<TaskFeedback>(null);

  const todayTasks = selectTasksForDate(tasks, todayKey);
  const { completedCount, completionRate, remainingCount, totalCount } = calculateTaskCompletionSummary(todayTasks);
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
  const animatedTotalTasks = useAnimatedNumber(totalCount, {
    duration: SUMMARY_PROGRESS_ANIMATION_MS,
    easing: "easeInOut",
  });
  const tempo = calculateTaskTempo({ completedCount, remainingCount });
  const editingTask = selectTaskById(tasks, editingTaskId);
  const displayName = profile?.displayName ?? "Kullanıcı";
  const firstName = displayName.split(" ")[0] || displayName;
  const displayedCompletionRate = Math.round(animatedCompletionRate);
  const displayedCompletedCount = Math.round(animatedCompletedCount);
  const displayedRemainingCount = Math.round(animatedRemainingCount);
  const displayedTotalTasks = Math.round(animatedTotalTasks);
  const summaryProgressStyle = {
    "--summary-progress-angle": `${animatedCompletionRate * 3.6}deg`,
  } as CSSProperties;

  useEffect(() => {
    if (!taskFeedback) return;

    const timeout = window.setTimeout(() => setTaskFeedback(null), 3200);
    return () => window.clearTimeout(timeout);
  }, [taskFeedback]);

  useEffect(() => {
    const suggestion = readFirstTaskSuggestion();
    if (!suggestion) return;

    setFirstTaskSuggestion(suggestion);
    void trackProductEvent("first_task_cta_shown", { source: "today" });
  }, []);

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

  const loadChatHistory = useCallback(
    async ({ date, threadId, signal }: { date: string; threadId?: string | null; signal?: AbortSignal }) => {
      setChatHistoryLoading(true);
      setAssistantError("");

      try {
        const params = new URLSearchParams({ date });

        if (threadId) {
          params.set("threadId", threadId);
        }

        const response = await fetch(`/api/ai/chat?${params.toString()}`, { signal });
        const data = (await response.json().catch(() => ({}))) as ChatHistoryResponse;

        if (!response.ok) {
          throw new Error(data.error || "Sohbet geçmişi yüklenemedi.");
        }

        const messages = (data.messages ?? []).filter(
          (message): message is NonNullable<ChatHistoryResponse["messages"]>[number] =>
            message.role === "user" || message.role === "assistant",
        );

        setChatThreads(data.threads ?? []);
        setSelectedChatDate(data.selectedDate ?? date);
        setActiveThreadId(data.threadId ?? null);
        setChatMessages(
          messages.length
            ? messages.map((message) => ({
                id: message.id,
                role: message.role,
                content: message.content,
                memoryAction: getMemoryAction(message.memoryAction),
              }))
            : [{ id: "initial-assistant-message", role: "assistant", content: initialAssistantText }],
        );
      } catch (historyError) {
        if (historyError instanceof DOMException && historyError.name === "AbortError") return;

        console.error("[today/chat] history load failed", historyError);
        setAssistantError("Sohbet geçmişi yüklenemedi.");
      } finally {
        if (!signal?.aborted) {
          setChatHistoryLoading(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadChatHistory({ date: todayKey, signal: controller.signal });

    return () => controller.abort();
  }, [loadChatHistory, todayKey]);

  const openCreateModal = () => {
    setEditingTaskId(null);
    setInitialTaskTitle("");
    setModalOpen(true);
  };

  const openOnboardingTaskModal = () => {
    if (!firstTaskSuggestion) return;

    setEditingTaskId(null);
    setInitialTaskTitle(firstTaskSuggestion);
    setModalOpen(true);
    void trackProductEvent("first_task_cta_clicked", { source: "today" });
  };

  const dismissFirstTaskSuggestion = () => {
    clearFirstTaskSuggestion();
    setFirstTaskSuggestion(null);
    setInitialTaskTitle("");
    void trackProductEvent("first_task_cta_dismissed", { source: "today" });
  };

  const openEditModal = (task: AppTask) => {
    setEditingTaskId(task.id);
    setInitialTaskTitle("");
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
    setEditingTaskId(null);
    setInitialTaskTitle("");
  };

  const handleSaveTask = async (values: TaskFormValues) => {
    const result = await saveTask(values, editingTask?.id);
    if (!result.ok) throw new Error(result.error);
    if (!editingTask && firstTaskSuggestion && values.title.trim() === firstTaskSuggestion) {
      clearFirstTaskSuggestion();
      setFirstTaskSuggestion(null);
    }
    closeModal();
  };

  const handleToggleTask = async (task: AppTask) => {
    const completing = task.status !== "done";
    const result = await toggleTask(task);

    if (completing && result.ok) {
      setTaskFeedback({
        id: `${task.id}-${Date.now()}`,
        message: `+${task.xpReward} XP kaydedildi. Streak ve progress güncellendi.`,
      });
    }
  };

  const upsertChatThread = useCallback((thread: TodayChatThread) => {
    setChatThreads((threads) => [thread, ...threads.filter((item) => item.id !== thread.id)]);
  }, []);

  const handleSelectChatThread = useCallback(
    (thread: TodayChatThread) => {
      void loadChatHistory({ date: thread.threadDate, threadId: thread.id });
    },
    [loadChatHistory],
  );

  const handleCreateChatThread = useCallback(async () => {
    if (assistantLoading || chatHistoryLoading) return;

    setAssistantError("");
    setChatHistoryLoading(true);

    try {
      const response = await fetch("/api/ai/chat/threads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date: todayKey }),
      });
      const data = (await response.json().catch(() => ({}))) as ChatThreadCreateResponse;

      if (!response.ok || !data.thread) {
        throw new Error(data.error || "Yeni sohbet açılamadı.");
      }

      upsertChatThread(data.thread);
      setActiveThreadId(data.thread.id);
      setSelectedChatDate(data.thread.threadDate);
      setChatMessages([{ id: "initial-assistant-message", role: "assistant", content: initialAssistantText }]);
    } catch (createError) {
      setAssistantError(createError instanceof Error ? createError.message : "Yeni sohbet açılamadı.");
    } finally {
      setChatHistoryLoading(false);
    }
  }, [assistantLoading, chatHistoryLoading, todayKey, upsertChatThread]);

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
        body: JSON.stringify({ message: cleanText, threadId: activeThreadId, date: selectedChatDate }),
      });
      const data = (await response.json().catch(() => ({}))) as ChatPostResponse;

      if (!response.ok || !data.reply) {
        throw new Error(data.error || "AI cevabı alınamadı.");
      }

      if (data.thread) {
        upsertChatThread(data.thread);
        setActiveThreadId(data.thread.id);
        setSelectedChatDate(data.thread.threadDate);
      } else if (data.threadId) {
        setActiveThreadId(data.threadId);
      }

      setChatMessages((messages) => [
        ...messages,
        {
          id: `assistant-${Date.now()}`,
          role: "assistant",
          content: data.reply ?? "",
          animate: true,
          memoryAction: getMemoryAction(data.memoryAction),
        },
      ]);
    } catch (sendError) {
      setAssistantError(sendError instanceof Error ? sendError.message : "AI cevabı alınamadı.");
    } finally {
      setAssistantLoading(false);
    }
  };

  return (
    <main className="space-y-5">
      <TodayHero firstName={firstName} onCreateTask={openCreateModal} />

      {error ? (
        <Card className="border-rose/20 bg-pink-50 p-4 text-sm font-semibold text-rose" padding="none">
          {error}
        </Card>
      ) : null}

      {firstTaskSuggestion ? (
        <Card className="border-primary/15 bg-lilac/60 p-4" padding="none" data-testid="first-task-cta">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-bold text-primary">Onboarding sonrasi ilk kucuk adim</p>
              <p className="mt-1 text-sm font-semibold text-ink">{firstTaskSuggestion}</p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                onClick={dismissFirstTaskSuggestion}
                className="h-10 rounded-button border border-border bg-[var(--surface-card)] px-4 text-sm font-semibold text-muted transition hover:text-primary"
              >
                Simdilik gec
              </button>
              <button
                type="button"
                onClick={openOnboardingTaskModal}
                className="h-10 rounded-button bg-primary-soft px-4 text-sm font-semibold text-white shadow-button transition"
              >
                Gorev olarak ekle
              </button>
            </div>
          </div>
        </Card>
      ) : null}

      <section className="grid grid-cols-1 gap-5 xl:h-[calc(100dvh-190px)] xl:min-h-[760px] xl:grid-cols-[minmax(0,1fr)_390px] 2xl:grid-cols-[minmax(0,1fr)_430px]">
        {/* Beslenme kartı sohbet kolonunun üstünde: xl'de yüksekliği sohbetten düşer, görev kolonu kısalmaz.
            DOM/Tab sırası (kart → sohbet → Özet ve Görevler) xl'deki sol → sağ düzeni izler. <1280'de yan kolon
            order-first ile görsel olarak öne alınır; orada Tab sırası görsel sırayla örtüşmez (bilinçli ödünleşim). */}
        <div className="grid min-h-0 min-w-0 grid-cols-1 gap-5 xl:grid-rows-[auto_minmax(0,1fr)]">
          <TodayNutritionCard />
          <TodayAssistantCard
            messages={chatMessages}
            threads={chatThreads}
            activeThreadId={activeThreadId}
            selectedDate={selectedChatDate}
            todayKey={todayKey}
            draft={assistantDraft}
            loading={assistantLoading}
            historyLoading={chatHistoryLoading}
            error={assistantError}
            chatScrollRef={chatScrollRef}
            onThreadSelect={handleSelectChatThread}
            onCreateThread={handleCreateChatThread}
            onDraftChange={setAssistantDraft}
            onSendMessage={sendAssistantMessage}
            onFinishMessageAnimation={finishMessageAnimation}
            onScrollChatToBottom={scrollChatToBottom}
          />
        </div>

        <div className="order-first grid min-h-0 grid-cols-1 gap-5 xl:order-none xl:grid-rows-[auto_minmax(0,1fr)]">
          <TodaySummaryCard
            completionRate={displayedCompletionRate}
            completedCount={displayedCompletedCount}
            remainingCount={displayedRemainingCount}
            totalTasks={displayedTotalTasks}
            tempo={tempo}
            progressStyle={summaryProgressStyle}
          />
          <TodayTasksCard
            loading={loading}
            tasks={todayTasks}
            remainingCount={displayedRemainingCount}
            completedCount={displayedCompletedCount}
            onCreateTask={openCreateModal}
            onToggleTask={handleToggleTask}
            onEditTask={openEditModal}
            onDeleteTask={deleteTask}
          />
        </div>
      </section>

      <MotionConfig reducedMotion="user">
        <AnimatePresence>
          {taskFeedback ? (
            <motion.div
              key={taskFeedback.id}
              className="fixed bottom-28 left-1/2 z-[70] w-[min(380px,calc(100vw-32px))] -translate-x-1/2 rounded-[18px] border border-success/20 bg-white px-4 py-3 text-sm font-semibold text-success shadow-[0_18px_54px_rgba(65,40,130,0.16)] lg:bottom-5"
              variants={centeredPopupToastVariants}
              initial="hidden"
              animate="visible"
              exit="exit"
            >
              {taskFeedback.message}
            </motion.div>
          ) : null}
        </AnimatePresence>
      </MotionConfig>

      <TaskFormModal
        open={modalOpen}
        mode={editingTask ? "edit" : "create"}
        task={editingTask}
        defaultDate={todayKey}
        initialTitle={initialTaskTitle}
        onClose={closeModal}
        onSubmit={handleSaveTask}
      />
      <TaskUndoToast task={deletedTask} onUndo={undoDeleteTask} onDismiss={dismissDeletedTask} />
    </main>
  );
}

async function trackProductEvent(eventType: string, metadata: Record<string, string>) {
  await fetch("/api/product-events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ eventType, metadata }),
  }).catch(() => undefined);
}

function getMemoryAction(memoryAction: ChatMemoryActionResponse | undefined) {
  const content = memoryAction?.content?.trim();

  if (memoryAction?.status !== "completed" || !content) {
    return undefined;
  }

  if (memoryAction.routeType === "memory_remember") {
    return {
      label: "Bellek güncellendi",
      content,
      kind: "remember" as const,
    };
  }

  if (memoryAction.routeType === "memory_forget") {
    return {
      label: "Bellek güncellendi",
      content,
      kind: "forget" as const,
    };
  }

  return undefined;
}
