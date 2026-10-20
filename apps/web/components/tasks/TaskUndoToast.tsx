"use client";

import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { X } from "lucide-react";
import { AppTask } from "@/lib/task-data";
import {
  liftHover,
  motionTransitions,
  popupToastVariants,
  tapScale,
} from "@/lib/motion-presets";

type TaskUndoToastProps = {
  task: AppTask | null;
  onUndo: () => void | Promise<unknown>;
  onDismiss: () => void;
};

export function TaskUndoToast({ task, onUndo, onDismiss }: TaskUndoToastProps) {
  return (
    <MotionConfig reducedMotion="user">
      <AnimatePresence>
        {task ? (
          <motion.div
            key={task.id}
            className="fixed inset-x-0 bottom-28 z-[70] mx-auto w-[min(360px,calc(100vw-32px))] rounded-[18px] border border-primary/15 bg-white p-3 shadow-[0_18px_54px_rgba(65,40,130,0.18)] lg:inset-x-auto lg:bottom-5 lg:right-5 lg:mx-0"
            variants={popupToastVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
          >
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-ink">Görev silindi</p>
                <p className="mt-0.5 truncate text-xs font-medium text-[#6B6684]">{task.title}</p>
              </div>
              <motion.button
                type="button"
                onClick={onDismiss}
                aria-label="Bildirimi kapat"
                className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#7780A0] transition hover:bg-lilac hover:text-primary"
                whileTap={tapScale}
                transition={motionTransitions.hover}
              >
                <X size={16} />
              </motion.button>
            </div>
            <motion.button
              type="button"
              onClick={onUndo}
              className="mt-3 h-10 w-full rounded-[14px] bg-primary-soft text-sm font-semibold text-white shadow-button transition"
              whileHover={liftHover}
              whileTap={tapScale}
              transition={motionTransitions.hover}
            >
              Geri al
            </motion.button>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </MotionConfig>
  );
}
