// Beslenme formlarının ortak alan stilleri; tasarım token'larını kullanır.
// Odak göstergesi globals.css'teki 2px primary :focus-visible outline'ıdır; burada kaldırılmaz/ezilmez.
export const nutritionInputClassName =
  "h-11 w-full min-w-0 rounded-[14px] border border-border bg-[var(--surface-control)] px-3 text-sm font-medium text-ink outline-none transition placeholder:text-muted focus:border-primary/50";

export const nutritionLabelClassName = "mb-1.5 block text-xs font-semibold text-muted";

// 1024–1535 yoğunluk kuralı h-12'yi 42px'e indirir; touch'ta min-height ile 48px birincil hedef korunur.
export const nutritionTouchTargetClassName = "[@media(pointer:coarse)]:min-h-12";

export const nutritionIconButtonClassName =
  "grid h-11 w-11 shrink-0 place-items-center rounded-full text-muted transition hover:bg-lilac hover:text-primary disabled:opacity-50";
