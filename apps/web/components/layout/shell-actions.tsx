"use client";

import { createContext, useContext, useEffect, useRef, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { createPortal } from "react-dom";

// Sayfanın sabit alt katmanı için kabuk yuvası (<1024; ör. Asistan yazma alanı). Yuva DOM'da içerikten sonra, alt
// nav'dan önce durur: Tab sırası içerik → katman → nav. Konum (nav'ın hemen üstü, yan boşluk), katman sırası ve html
// scroll-padding'i kabuk verir (shell.module.css .dock). ≥1024'te yuva gizlidir; sayfa orada kendi düzenini kullanır.
//
// Kullanım (sayfa bileşeninde): <ShellBottomDock>{yazmaAlanı}</ShellBottomDock>

export const ShellDockContext = createContext<HTMLElement | null>(null);

export function ShellBottomDock({ children }: { children: ReactNode }) {
  const dock = useContext(ShellDockContext);
  return dock ? createPortal(children, dock) : null;
}

// Mobil üst bardaki "+" (P2): Bugün, Gün Akışı ve Plan'da varsayılanı kabuğun görev ekleme paneli (bugün tarihli).
// Sayfa kendi eylemini kaydederse (ör. Beslenme "Öğün ekle", Plan seçili gün) "+" onu çalıştırır; sayfa
// ayrılınca kayıt kalkar. Kayıt yoksa ve sayfada varsayılan yoksa "+" görünmez.
//
// Kullanım (sayfa bileşeninde):
//   useShellAddAction({ label: "Öğün ekle", onAdd: () => setMealSheetOpen(true) });

export type ShellAddAction = { label: string; run: () => void };

type ShellActionsValue = { setAddAction: Dispatch<SetStateAction<ShellAddAction | null>> };

export const ShellActionsContext = createContext<ShellActionsValue | null>(null);

export function useShellAddAction(action: { label: string; onAdd: () => void } | null) {
  const context = useContext(ShellActionsContext);
  const onAddRef = useRef(action?.onAdd);
  const label = action?.label ?? null;
  const setAddAction = context?.setAddAction;

  useEffect(() => {
    onAddRef.current = action?.onAdd;
  });

  useEffect(() => {
    if (!setAddAction || !label) return;
    const entry: ShellAddAction = { label, run: () => onAddRef.current?.() };
    setAddAction(entry);
    return () => setAddAction((current) => (current === entry ? null : current));
  }, [setAddAction, label]);
}
