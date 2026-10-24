"use client";

import { Button } from "@/components/ui/glass";

type FirstTaskCardProps = {
  title: string;
  onAdd: () => void;
  onDismiss: () => void;
};

/** Onboarding taslağından gelen ilk küçük adım önerisi (first_task_cta_* ürün olayları sayfada). */
export function FirstTaskCard({ title, onAdd, onDismiss }: FirstTaskCardProps) {
  return (
    <section
      aria-label="İlk küçük adım"
      data-testid="first-task-cta"
      className="glass-card lm-rise mt-[12px] flex flex-col gap-[12px] rounded-[24px] p-d-16 md:mt-0 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="min-w-0">
        <p className="lm-cap">İlk küçük adım</p>
        <p className="mt-[6px] break-words text-[15px] font-semibold leading-[21px]">{title}</p>
      </div>
      <div className="flex flex-none flex-wrap gap-[8px]">
        <Button variant="tint" onClick={onDismiss}>
          Şimdilik geç
        </Button>
        <Button size="md" onClick={onAdd}>
          Görev olarak ekle
        </Button>
      </div>
    </section>
  );
}
