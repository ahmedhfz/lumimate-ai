import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// Punto skalası (tailwind.config.ts fontSize) twMerge'e tanıtılır; tanıtılmazsa text-lm-body gibi sınıflar yazı rengi
// sanılır ve aynı çağrıdaki renk sınıfıyla (text-lm-ink, text-[var(--ink2)]) birbirini siler.
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [
        {
          text: [
            "lm-caption",
            "lm-footnote",
            "lm-body",
            "lm-input",
            "lm-headline",
            "lm-title3",
            "lm-title2",
            "lm-title1",
            "lm-display",
            "lm-hero",
          ],
        },
      ],
    },
  },
});

// Tailwind class birleştirme yardımcısı: koşullu classları çakışmasız toplar.
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
