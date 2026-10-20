"use client";

import { FormEvent, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { CalendarDays, Clock3, FileText, Flag, Layers3, Tag, X } from "lucide-react";
import {
  AppTask,
  TaskFormValues,
  categoryDefaultColor,
  categoryOptions,
  getTodayDateKey,
  priorityOptions,
  taskColorOptions,
} from "@/lib/task-data";
import { Button } from "@/components/ui/Button";
import {
  modalBackdropVariants,
  modalSurfaceVariants,
  motionTransitions,
  tapScale,
} from "@/lib/motion-presets";

type TaskFormModalProps = {
  open: boolean;
  mode: "create" | "edit";
  task?: AppTask | null;
  defaultDate?: string;
  initialTitle?: string;
  onClose: () => void;
  onSubmit: (values: TaskFormValues) => void | Promise<void>;
};

const emptyForm = (defaultDate: string = getTodayDateKey(), initialTitle = ""): TaskFormValues => ({
  title: initialTitle,
  description: "",
  category: "İş",
  color: "blue",
  priority: "medium",
  dueDate: defaultDate,
  startTime: "09:00",
  endTime: "10:00",
});

function getSubmitErrorMessage(error: unknown) {
  if (error instanceof Error) {
    return error.message;
  }

  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) {
      return message;
    }
  }

  return "Görev kaydedilemedi.";
}

export function TaskFormModal({
  open,
  mode,
  task,
  defaultDate,
  initialTitle,
  onClose,
  onSubmit,
}: TaskFormModalProps) {
  const [values, setValues] = useState<TaskFormValues>(() => emptyForm(defaultDate));
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [mounted, setMounted] = useState(false);
  const titleId = useId();
  const formRef = useRef<HTMLFormElement>(null);

  // Portal yalnız client'ta hazır; modal sayfanın space-y margin'inden ve yoğunluk kurallarından ayrılır.
  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open || !mounted) return;

    // Modal açıkken arka sayfa kaymaz; kilit body'de durur ki viewport'a yayılsın ve sticky header yerinde kalsın.
    const { body } = document;
    const previousOverflow = body.style.overflow;
    const previousPaddingRight = body.style.paddingRight;
    // Klasik (yer kaplayan) scrollbar kalkınca sayfa yana kaymasın diye genişliği padding ile korunur.
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
    body.style.overflow = "hidden";
    if (scrollbarWidth > 0) body.style.paddingRight = `${scrollbarWidth}px`;

    // Odak dialog'a taşınır; kapanınca açan öğeye döner.
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    formRef.current?.focus({ preventScroll: true });

    return () => {
      body.style.overflow = previousOverflow;
      body.style.paddingRight = previousPaddingRight;
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, [mounted, open]);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
        return;
      }

      // aria-modal: Tab dialog içinde döner.
      const form = formRef.current;
      if (event.key !== "Tab" || !form) return;
      const focusable = form.querySelectorAll<HTMLElement>("button:not(:disabled), input, select, textarea");
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;
      const active = document.activeElement;
      if (!form.contains(active)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && (active === first || active === form)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose, open]);

  useEffect(() => {
    if (!open) return;

    setError("");
    setSubmitting(false);
    setValues(
      task
        ? {
            title: task.title,
            description: task.description,
            category: task.category,
            color: task.color ?? categoryDefaultColor[task.category] ?? "purple",
            priority: task.priority,
            dueDate: task.dueDate,
            startTime: task.startTime,
            endTime: task.endTime,
            status: task.status,
          }
        : emptyForm(defaultDate, initialTitle),
    );
  }, [defaultDate, initialTitle, open, task]);

  const updateValue = <K extends keyof TaskFormValues>(key: K, value: TaskFormValues[K]) => {
    setValues((current) => ({ ...current, [key]: value }));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!values.title.trim()) {
      setError("Görev başlığı gerekli.");
      return;
    }

    if (values.endTime && values.startTime && values.endTime < values.startTime) {
      setError("Bitiş saati başlangıç saatinden önce olamaz.");
      return;
    }

    try {
      setSubmitting(true);
      await onSubmit({
        ...values,
        title: values.title.trim(),
        description: values.description.trim(),
      });
    } catch (submitError) {
      setError(getSubmitErrorMessage(submitError));
      setSubmitting(false);
    }
  };

  if (!mounted) return null;

  return createPortal(
    <MotionConfig reducedMotion="user">
      <AnimatePresence>
        {open ? (
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="fixed inset-0 z-50 grid items-end bg-[#17133A]/28 px-0 py-0 backdrop-blur-sm sm:place-items-center sm:px-4 sm:py-6"
            variants={modalBackdropVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
          >
            <motion.form
              ref={formRef}
              tabIndex={-1}
              onSubmit={handleSubmit}
              className="theme-scrollbar max-h-[92dvh] w-full max-w-[620px] origin-bottom overflow-y-auto overscroll-contain rounded-t-[20px] outline-none border border-border bg-white p-3 shadow-[0_28px_90px_rgba(65,40,130,0.22)] sm:max-h-full sm:rounded-[24px] sm:p-5"
              variants={modalSurfaceVariants}
            >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id={titleId} className="text-2xl font-semibold text-ink">
              {mode === "edit" ? "Görevi düzenle" : "Görev ekle"}
            </h2>
            <p className="mt-1 text-sm font-normal text-[#53607C]">
              Tarih, saat, açıklama, kategori ve öncelik bilgisini belirle.
            </p>
          </div>
          <motion.button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-border text-[#53607C] transition hover:border-primary/30 hover:bg-lilac hover:text-primary"
            whileTap={tapScale}
            transition={motionTransitions.hover}
          >
            <X size={20} />
          </motion.button>
        </div>

        <div className="mt-5 space-y-4">
          <label className="block">
            <span className="mb-2 flex items-center gap-2 text-sm font-semibold text-[#53607C]">
              <FileText size={18} className="text-primary" />
              Başlık
            </span>
            <input
              value={values.title}
              onChange={(event) => updateValue("title", event.target.value)}
              placeholder="Örn. Teklif dosyasını tamamla"
              className="h-12 w-full rounded-[16px] border border-border bg-lilac/35 px-4 text-sm font-medium text-ink outline-none transition placeholder:text-[#98A0B9] focus:border-primary/40 focus:bg-white"
            />
          </label>

          <label className="block">
            <span className="mb-2 flex items-center gap-2 text-sm font-semibold text-[#53607C]">
              <Layers3 size={18} className="text-primary" />
              Açıklama
            </span>
            <textarea
              value={values.description}
              onChange={(event) => updateValue("description", event.target.value)}
              placeholder="Görevin kapsamını veya notlarını yaz."
              rows={3}
              className="w-full resize-none rounded-[16px] border border-border bg-lilac/35 px-4 py-3 text-sm font-medium leading-6 text-ink outline-none transition placeholder:text-[#98A0B9] focus:border-primary/40 focus:bg-white"
            />
          </label>

          <div className="grid gap-4 sm:grid-cols-3">
            <label className="block">
              <span className="mb-2 flex items-center gap-2 text-sm font-semibold text-[#53607C]">
                <CalendarDays size={18} className="text-primary" />
                Tarih
              </span>
              <input
                type="date"
                value={values.dueDate}
                onChange={(event) => updateValue("dueDate", event.target.value)}
                className="h-12 w-full rounded-[16px] border border-border bg-lilac/35 px-3 text-sm font-semibold text-ink outline-none focus:border-primary/40"
              />
            </label>
            <label className="block">
              <span className="mb-2 flex items-center gap-2 text-sm font-semibold text-[#53607C]">
                <Clock3 size={18} className="text-primary" />
                Başlangıç
              </span>
              <input
                type="time"
                value={values.startTime}
                onChange={(event) => updateValue("startTime", event.target.value)}
                className="h-12 w-full rounded-[16px] border border-border bg-lilac/35 px-3 text-sm font-semibold text-ink outline-none focus:border-primary/40"
              />
            </label>
            <label className="block">
              <span className="mb-2 flex items-center gap-2 text-sm font-semibold text-[#53607C]">
                <Clock3 size={18} className="text-primary" />
                Bitiş
              </span>
              <input
                type="time"
                value={values.endTime}
                onChange={(event) => updateValue("endTime", event.target.value)}
                className="h-12 w-full rounded-[16px] border border-border bg-lilac/35 px-3 text-sm font-semibold text-ink outline-none focus:border-primary/40"
              />
            </label>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="mb-2 flex items-center gap-2 text-sm font-semibold text-[#53607C]">
                <Tag size={18} className="text-primary" />
                Kategori
              </span>
              <select
                value={values.category}
                onChange={(event) => {
                  const nextCategory = event.target.value;
                  updateValue("category", nextCategory);
                  updateValue("color", categoryDefaultColor[nextCategory] ?? "purple");
                }}
                className="h-12 w-full rounded-[16px] border border-border bg-lilac/35 px-3 text-sm font-semibold text-ink outline-none focus:border-primary/40"
              >
                {categoryOptions.map((category) => (
                  <option key={category}>{category}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-2 flex items-center gap-2 text-sm font-semibold text-[#53607C]">
                <Flag size={18} className="text-primary" />
                Öncelik
              </span>
              <select
                value={values.priority}
                onChange={(event) => updateValue("priority", event.target.value as TaskFormValues["priority"])}
                className="h-12 w-full rounded-[16px] border border-border bg-lilac/35 px-3 text-sm font-semibold text-ink outline-none focus:border-primary/40"
              >
                {priorityOptions.map((priority) => (
                  <option key={priority.value} value={priority.value}>
                    {priority.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div>
            <span className="mb-2 flex items-center gap-2 text-sm font-semibold text-[#53607C]">
              <Tag size={18} className="text-primary" />
              Renk
            </span>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
              {taskColorOptions.map((color) => {
                const active = values.color === color.value;

                return (
                  <button
                    key={color.value}
                    type="button"
                    onClick={() => updateValue("color", color.value)}
                    className={`flex h-11 items-center justify-center gap-2 rounded-[14px] border px-3 text-sm font-semibold transition hover:-translate-y-0.5 ${color.className} ${
                      active ? "ring-2 ring-primary/25" : ""
                    }`}
                  >
                    <span className="h-3 w-3 rounded-full bg-current" />
                    {color.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {error ? (
          <p className="mt-4 rounded-[14px] border border-rose/20 bg-pink-50 px-4 py-3 text-sm font-semibold text-rose">
            {error}
          </p>
        ) : null}

        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" className="w-full sm:w-auto" onClick={onClose}>
            Vazgeç
          </Button>
          <Button type="submit" className="w-full sm:w-auto" disabled={submitting}>
            {submitting ? "Kaydediliyor" : mode === "edit" ? "Değişiklikleri kaydet" : "Görevi ekle"}
          </Button>
        </div>
            </motion.form>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </MotionConfig>,
    document.body,
  );
}
