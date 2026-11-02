"use client";

import { createContext, useContext } from "react";

// Kabuğun sayfa bağımsız komutları (ShellLayout sağlar): komut paleti, klavye kısayolları ve Lumi önerileri kullanır.
// Görev detayı ve görev ekleme paneli kabuğa aittir; bulunulan sayfadan ayrılmadan açılır.

export type ShellCommands = {
  /** Görev detayını bulunulan sayfada açar (kabuğun paneli). Görev yüklü listelerde (aktif aralık + bugün) olmalı. */
  openTask: (taskId: string) => void;
  /**
   * Görev ekleme paneli. Başlık verilirse bugün tarihli panel o başlıkla açılır; verilmezse sayfanın kendi "Görev ekle"
   * eylemi (Plan ve Gün Akışı'nda seçili gün) varsa o, yoksa bugün tarihli panel.
   */
  createTask: (title?: string) => void;
  /** Öğün ekleme: Beslenme'deyse paneli açar, değilse Beslenme'ye gidip açar. */
  addMeal: () => void;
  /** Klavye kısayolları listesi. */
  showShortcuts: () => void;
};

export const ShellCommandsContext = createContext<ShellCommands | null>(null);

/** Kabuk dışında (ör. testte) null. */
export function useShellCommands(): ShellCommands | null {
  return useContext(ShellCommandsContext);
}
