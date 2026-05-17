import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

// Tailwind class birleştirme yardımcısı: koşullu classları çakışmasız toplar.
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
