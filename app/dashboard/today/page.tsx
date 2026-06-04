"use client";

import { type CSSProperties, useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { AppTask, TaskFormValues, getTodayDateKey } from "@/lib/task-data";
import { calculateTaskCompletionSummary, calculateTaskTempo } from "@/lib/features/tasks/calculations";
import { selectTaskById, selectTasksForDate } from "@/lib/features/tasks/selectors";
import { useDashboardProfile, useDashboardTasks } from "@/lib/use-dashboard-data";
import { useAnimatedNumber } from "@/lib/use-animated-number";
import { Card } from "@/components/ui/Card";
import { TaskFormModal } from "@/components/tasks/TaskFormModal";
import { TaskUndoToast } from "@/components/tasks/TaskUndoToast";
import { TodayAssistantCard } from "@/components/dashboard/today/TodayAssistantCard";
import { TodayHero } from "@/components/dashboard/today/TodayHero";
import { TodaySummaryCard } from "@/components/dashboard/today/TodaySummaryCard";
import { TodayTasksCard } from "@/components/dashboard/today/TodayTasksCard";
import type { TodayChatMessage } from "@/components/dashboard/today/types";
import { centeredPopupToastVariants } from "@/lib/motion-presets";

const initialAssistantText = "Bugün için tek hedef: sıradaki küçük adımı seç ve ilerlet.";
const SUMMARY_PROGRESS_ANIMATION_MS = 2200;

type TaskFeedback = {
  id: string;
  message: string;
} | null;

type ChatHistoryResponse = {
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
  error?: string;
  memoryAction?: ChatMemoryActionResponse;
};

export default function TodayPage() {
  const todayKey = getTodayDateKey();
  const profile = useDashboardProfile();
  const { tasks, loading, error, saveTask, toggleTask, deleteTask, deletedTask, undoDeleteTask, dismissDeletedTask } = useDashboardTasks();
  const [assistantDraft, setAssistantDraft] = useState("");
  const [chatMessages, setChatMessages] = useState<TodayChatMessage[]>([
    { id: "initial-assistant-message", role: "assistant", content: initialAssistantText },
  ]);
  const [assistantLoading, setAssistantLoading] = useState(false);
  const [assistantError, setAssistantError] = useState("");
  const chatScrollRef = useRef<HTMLDivElement>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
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
                memoryAction: getMemoryAction(message.memoryAction),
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

  const handleToggleTask = async (task: AppTask) => {
    const completing = task.status !== "done";
    await toggleTask(task);

    if (completing) {
      setTaskFeedback({
        id: `${task.id}-${Date.now()}`,
        message: `+${task.xpReward} XP kaydedildi. Streak ve progress güncellendi.`,
      });
    }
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
      const data = (await response.json().catch(() => ({}))) as ChatPostResponse;

      if (!response.ok || !data.reply) {
        throw new Error(data.error || "AI cevabı alınamadı.");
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

      <section className="grid gap-5 lg:h-[calc(100vh-190px)] lg:min-h-[620px] lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_390px] 2xl:grid-cols-[minmax(0,1fr)_430px]">
        <TodayAssistantCard
          messages={chatMessages}
          draft={assistantDraft}
          loading={assistantLoading}
          error={assistantError}
          chatScrollRef={chatScrollRef}
          onDraftChange={setAssistantDraft}
          onSendMessage={sendAssistantMessage}
          onFinishMessageAnimation={finishMessageAnimation}
          onScrollChatToBottom={scrollChatToBottom}
        />

        <div className="grid min-h-0 gap-5 lg:grid-rows-[auto_minmax(0,1fr)]">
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
              className="fixed bottom-5 left-1/2 z-[70] w-[min(380px,calc(100vw-32px))] -translate-x-1/2 rounded-[18px] border border-success/20 bg-white px-4 py-3 text-sm font-semibold text-success shadow-[0_18px_54px_rgba(65,40,130,0.16)]"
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
        onClose={closeModal}
        onSubmit={handleSaveTask}
      />
      <TaskUndoToast task={deletedTask} onUndo={undoDeleteTask} onDismiss={dismissDeletedTask} />
    </main>
  );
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
