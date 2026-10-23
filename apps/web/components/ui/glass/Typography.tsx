import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";

type SectionCaptionProps = HTMLAttributes<HTMLElement> & {
  /** Bölüm başlığı olarak kullanılıyorsa h2/h3 verin; varsayılan p. */
  as?: "p" | "h2" | "h3" | "span";
};

// Büyük harfli mor bölüm etiketi (prototip .lm-cap): 12px, 650, 0.08em.
export function SectionCaption({ as: Tag = "p", className, ...props }: SectionCaptionProps) {
  return <Tag className={cn("lm-cap", className)} {...props} />;
}

type PageTitleProps = {
  title: ReactNode;
  subtitle?: ReactNode;
  /** Başlığın sağındaki kontroller (segmented, buton). Dar ekranda alta sarar. */
  actions?: ReactNode;
  className?: string;
  id?: string;
};

// Sayfa başlığı (prototip .lm-h1: 32/38, ≥1024 34/40) ve alt satır (.lm-sub).
export function PageTitle({ title, subtitle, actions, className, id }: PageTitleProps) {
  return (
    <div className={cn("flex flex-wrap items-end justify-between gap-x-[20px] gap-y-[12px]", className)}>
      <div className="min-w-0">
        <h1 id={id} className="lm-h1">
          {title}
        </h1>
        {subtitle ? <p className="lm-sub">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-[10px]">{actions}</div> : null}
    </div>
  );
}
