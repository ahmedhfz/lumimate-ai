"use client";

import { useRef, useState } from "react";
import { Sheet, useToast } from "@/components/ui/glass";
import { categoryDefaultColor } from "@/lib/features/tasks/constants";
import { AppTask, TaskFormValues, getTodayDateKey } from "@/lib/task-data";
import { TaskFormBody } from "./TaskForm";
import { TaskNoticeToast } from "./TaskNoticeToast";
import { prefersFieldAutofocus, useOpenSession } from "./task-hooks";
import { TaskToastScope } from "./task-toast";
import { SINGLE_OCCURRENCE_NOTICE, taskSavedToastText } from "@/lib/features/tasks/recurrence";
import { defaultTaskTimes, taskToFormValues } from "./task-visuals";

type TaskFormModalProps = {
  open: boolean;
  mode: "create" | "edit";
  task?: AppTask | null;
  defaultDate?: string;
  initialTitle?: string;
  onClose: () => void;
  /** Hata durumunda fırlatmalı (mesaj formda gösterilir); başarıda sayfa paneli kapatır. */
  onSubmit: (values: TaskFormValues) => void | Promise<void>;
};

function createValues(dateKey: string, todayKey: string, initialTitle = ""): TaskFormValues {
  return {
    title: initialTitle,
    description: "",
    category: "İş",
    color: categoryDefaultColor["İş"] ?? "blue",
    priority: "medium",
    dueDate: dateKey,
    ...defaultTaskTimes(dateKey, todayKey),
  };
}

/**
 * Görev ekle / düzenle paneli (Liquid Glass Sheet: <1024 alttan panel, ≥1024 ortalı diyalog).
 * Prop API'si eski modal ile aynıdır. Kaydetme iyimserdir (saveTask sunucuyu beklemez): panel hemen kapanır ve
 * genel toast'ı kendisi gösterir ("Görev eklendi" / "Görev güncellendi"); sayfa ayrıca toast göstermemeli.
 * Sunucu hatası sonradan gelir: TaskNoticeToast "Görev eklenemedi · Tekrar dene" gösterir (kabuktaki panel her
 * dashboard sayfasında bağlı olduğu için köprü burada da durur).
 */
export function TaskFormModal(props: TaskFormModalProps) {
  return (
    <TaskToastScope>
      <TaskFormModalPanel {...props} />
    </TaskToastScope>
  );
}

type FormSnapshot = { editing: AppTask | null; defaultDate?: string; initialTitle?: string };

function TaskFormModalPanel({ open, mode, task, defaultDate, initialTitle, onClose, onSubmit }: TaskFormModalProps) {
  const { showToast } = useToast();
  const focusRef = useRef<HTMLInputElement | null>(null);
  const session = useOpenSession(open);
  const todayKey = getTodayDateKey();
  const live: FormSnapshot = { editing: mode === "edit" && task ? task : null, defaultDate, initialTitle };
  // Kapanış animasyonu sürerken panel son açık hâliyle kalır: sayfalar kapatırken düzenlenen görevi de sıfırlar
  // (editingTaskId → null); canlı prop'larla başlık "Yeni görev"e döner, form boş hâliyle yeniden bağlanırdı.
  const [frozen, setFrozen] = useState<FormSnapshot>(live);
  if (
    open &&
    (frozen.editing !== live.editing || frozen.defaultDate !== live.defaultDate || frozen.initialTitle !== live.initialTitle)
  ) {
    setFrozen(live);
  }
  const { editing, defaultDate: shownDate, initialTitle: shownTitle } = open ? live : frozen;
  const initialValues = editing
    ? taskToFormValues(editing)
    : createValues(shownDate || todayKey, todayKey, shownTitle);

  const handleSubmit = async (values: TaskFormValues) => {
    await onSubmit(values);
    showToast({ text: taskSavedToastText(values, Boolean(editing), todayKey), kind: "done" });
  };

  return (
    <>
      <TaskNoticeToast />
      <Sheet
        open={open}
        onClose={onClose}
        title={editing ? "Görevi düzenle" : "Yeni görev"}
        size="lg"
        initialFocusRef={focusRef}
      >
        <TaskFormBody
          key={`${session}:${editing?.id ?? "new"}`}
          mode={editing ? "edit" : "create"}
          initialValues={initialValues}
          todayKey={todayKey}
          notice={editing?.recurrence ? SINGLE_OCCURRENCE_NOTICE : undefined}
          reminder={editing ? { kind: "task", taskId: editing.id } : { kind: "new" }}
          onSubmit={handleSubmit}
          onCancel={onClose}
          titleInputRef={(element) => {
            // Masaüstünde başlık alanı odak alır; dokunmatikte klavye paneli kapatmasın diye panel odaklanır.
            focusRef.current = element && !editing && prefersFieldAutofocus() ? element : null;
          }}
        />
      </Sheet>
    </>
  );
}
