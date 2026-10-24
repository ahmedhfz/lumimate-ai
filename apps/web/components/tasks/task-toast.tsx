"use client";

import type { ReactNode } from "react";
import { ToastProvider, useToast } from "@/components/ui/glass";

type ToastApi = ReturnType<typeof useToast>;

/**
 * Sayfada (kabukta) ToastProvider varsa onu döndürür, yoksa null.
 * useToast her çağrıda aynı context'i okur ve sağlayıcı yoksa fırlatır; hook sırası değişmez.
 */
export function useOptionalToast(): ToastApi | null {
  try {
    return useToast();
  } catch {
    return null;
  }
}

/**
 * Görev panelleri genel toast'ı kullanır. Kabuk henüz ToastProvider ile sarmadıysa (eski sayfalar)
 * panel kendi sağlayıcısını kurar ki useToast fırlatmasın; eski alt nav'ın üstünde kalır.
 */
export function TaskToastScope({ children }: { children: ReactNode }) {
  const toast = useOptionalToast();
  if (toast) return <>{children}</>;
  return <ToastProvider mobileBottomOffset={112}>{children}</ToastProvider>;
}
