"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { AlertCircle, CheckCircle2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  motionTransitions,
  tapScale,
  toastProgressTransition,
  toastVariants,
} from "@/lib/motion-presets";

type AuthToastProps = {
  type: "error" | "success";
  title: string;
  description: string;
  durationMs?: number;
  onClose?: () => void;
};

export function AuthToast({
  type,
  title,
  description,
  durationMs,
  onClose,
}: AuthToastProps) {
  const isSuccess = type === "success";
  const Icon = isSuccess ? CheckCircle2 : AlertCircle;
  const [visible, setVisible] = useState(true);
  const timeoutMs = durationMs ?? (isSuccess ? 2600 : 4400);
  const contentKey = `${type}:${title}:${description}`;

  const closeWithMotion = () => {
    setVisible(false);
  };

  useEffect(() => {
    setVisible(true);
    const timeout = window.setTimeout(closeWithMotion, timeoutMs);

    return () => window.clearTimeout(timeout);
    // Toast icerigi degistiginde sure yeniden baslasin.
  }, [contentKey, timeoutMs]);

  return (
    <MotionConfig reducedMotion="user">
      <AnimatePresence onExitComplete={onClose}>
        {visible ? (
          <motion.div
            key={contentKey}
            role="status"
            aria-live="polite"
            className={cn(
              "fixed left-1/2 top-5 z-50 flex w-[calc(100%-32px)] max-w-[430px] items-start gap-3 overflow-hidden rounded-[18px] border bg-white/78 px-4 py-3.5 text-left shadow-[0_22px_55px_rgba(108,74,190,0.20)] backdrop-blur-[16px]",
              isSuccess ? "border-[#BDEECD]" : "border-[#F0C6D0]",
            )}
            variants={toastVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
          >
            <span
              className={cn(
                "mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
                isSuccess
                  ? "bg-[#E9FBEF] text-[#2D9C58]"
                  : "bg-[#FFF0F4] text-[#C74362]",
              )}
            >
              <Icon size={20} />
            </span>

            <div className="min-w-0 flex-1">
              <p
                className={cn(
                  "text-[15px] font-bold leading-tight",
                  isSuccess ? "text-[#287F49]" : "text-[#A93651]",
                )}
              >
                {title}
              </p>
              <p className="mt-1 text-[14px] font-medium leading-relaxed text-[#6E648E]">
                {description}
              </p>
            </div>

            {onClose ? (
              <motion.button
                type="button"
                aria-label="Mesaji kapat"
                onClick={closeWithMotion}
                className="group -mx-1.5 -mb-1.5 -mt-1 grid size-11 shrink-0 place-items-center"
                whileTap={tapScale}
                transition={motionTransitions.hover}
              >
                {/* 44px dokunma kutusu; görünen 32px daire eski yerinde kalır. */}
                <span className="flex h-8 w-8 items-center justify-center rounded-full text-[#9B8CC8] transition group-hover:bg-white/70 group-hover:text-[#6D4AFF]">
                  <X size={17} />
                </span>
              </motion.button>
            ) : null}

            <motion.span
              aria-hidden="true"
              className={cn(
                "absolute inset-x-0 bottom-0 h-1 origin-left rounded-b-[18px]",
                isSuccess ? "bg-[#58D986]" : "bg-[#F07A9A]",
              )}
              initial={{ scaleX: 1 }}
              animate={{ scaleX: 0 }}
              transition={toastProgressTransition(timeoutMs)}
            />
          </motion.div>
        ) : null}
      </AnimatePresence>
    </MotionConfig>
  );
}
