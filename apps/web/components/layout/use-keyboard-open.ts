"use client";

import { useEffect } from "react";
import { initialKeyboardTracker, isTextEntry, nextKeyboardTracker } from "./keyboard-state";

export const KEYBOARD_OPEN_ATTR = "data-keyboard-open";

/**
 * Yazılım klavyesi açıkken `html[data-keyboard-open]` (kabuk kurar; hesap keyboard-state.ts). Kabuk ve sayfalar <1024'te
 * okur: alt menü gizlenir, Asistan yazma alanı klavyenin hemen üstüne iner, yapışık başlık kalır (shell.module.css,
 * assistant.module.css, globals.css). Yalnız düzen viewport'u gerçekten küçüldüğünde konur (Android Chrome,
 * `interactive-widget=resizes-content`); iOS'ta konmaz.
 *
 * Ölçüm `resize` olayında eşzamanlı yapılır: tarayıcı olayı aynı karenin boyamasından önce verir, alt menü klavyenin
 * üstünde bir kare bile görünmez. Yalnız dokunmatik birincil işaretçide (`pointer: coarse`) konur: masaüstünde yazı
 * alanı odaktayken pencereyi kısaltmak klavye sayılmaz.
 */
export function useKeyboardOpenFlag() {
  useEffect(() => {
    const root = document.documentElement;
    const touch = window.matchMedia("(pointer: coarse)");
    let tracker = initialKeyboardTracker(window.innerWidth, window.innerHeight);

    const update = () => {
      tracker = nextKeyboardTracker(tracker, {
        width: window.innerWidth,
        height: window.innerHeight,
        textEntry: isTextEntry(document.activeElement as HTMLElement | null),
      });
      if (tracker.open && touch.matches) root.setAttribute(KEYBOARD_OPEN_ATTR, "");
      else root.removeAttribute(KEYBOARD_OPEN_ATTR);
    };

    const viewport = window.visualViewport;
    window.addEventListener("resize", update);
    viewport?.addEventListener("resize", update);
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", update);
    update();
    return () => {
      window.removeEventListener("resize", update);
      viewport?.removeEventListener("resize", update);
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", update);
      root.removeAttribute(KEYBOARD_OPEN_ATTR);
    };
  }, []);
}
