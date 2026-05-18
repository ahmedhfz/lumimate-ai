import { AlertCircle, CheckCircle2, X } from "lucide-react";
import { cn } from "@/lib/utils";

type AuthToastProps = {
  type: "error" | "success";
  title: string;
  description: string;
  onClose?: () => void;
};

export function AuthToast({
  type,
  title,
  description,
  onClose,
}: AuthToastProps) {
  const isSuccess = type === "success";
  const Icon = isSuccess ? CheckCircle2 : AlertCircle;

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "fixed left-1/2 top-5 z-50 flex w-[calc(100%-32px)] max-w-[430px] -translate-x-1/2 items-start gap-3 rounded-[18px] border bg-white/78 px-4 py-3.5 text-left shadow-[0_22px_55px_rgba(108,74,190,0.20)] backdrop-blur-[16px] animate-[auth-toast-in_260ms_cubic-bezier(0.16,1,0.3,1)]",
        isSuccess ? "border-[#BDEECD]" : "border-[#F0C6D0]",
      )}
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
        <button
          type="button"
          aria-label="Mesaji kapat"
          onClick={onClose}
          className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#9B8CC8] transition hover:bg-white/70 hover:text-[#6D4AFF]"
        >
          <X size={17} />
        </button>
      ) : null}
    </div>
  );
}
