import { dashboardNavItems } from "@/lib/navigation";

// Klavye kısayolları (ShellLayout işler, "?" listeler). Harfler Türkçe küçük harfe çevrilerek eşlenir: Türkçe klavyede
// "i" ve "ı" ayrı tuştur, ikisi de İlerleme'ye gider.

/** G ardından basılan harf → sayfa. */
export const goShortcutKeys: Record<string, string> = {
  t: "/dashboard/today",
  p: "/dashboard/plan",
  a: "/dashboard/companion",
  b: "/dashboard/nutrition",
  i: "/dashboard/progress",
  ı: "/dashboard/progress",
};

/** "g" ile ikinci harf arasında beklenen en uzun süre (ms). */
export const GO_SEQUENCE_MS = 1500;

/** Kısayolun eşlendiği harf: Türkçe küçük harf ("İ" → "i", "I" → "ı"). */
export function shortcutLetter(key: string): string {
  return key.toLocaleLowerCase("tr-TR");
}

/** G dizisinin hedefi; eşleşmezse null. */
export function goShortcutTarget(key: string): string | null {
  return goShortcutKeys[shortcutLetter(key)] ?? null;
}

const navLabel = (href: string) => dashboardNavItems.find((item) => item.href === href)?.label ?? href;

/** "?" panelindeki liste (sırasıyla). Tuşlar ayrı ayrı kbd olarak çizilir. */
export const shortcutList: readonly { keys: readonly string[]; label: string }[] = [
  { keys: ["Ctrl", "K"], label: "Ara ve komutlar" },
  { keys: ["N"], label: "Yeni görev" },
  { keys: ["G", "T"], label: `${navLabel("/dashboard/today")}'e git` },
  { keys: ["G", "P"], label: `${navLabel("/dashboard/plan")}'a git` },
  { keys: ["G", "A"], label: `${navLabel("/dashboard/companion")}'a git` },
  { keys: ["G", "B"], label: `${navLabel("/dashboard/nutrition")}'ye git` },
  { keys: ["G", "İ"], label: `${navLabel("/dashboard/progress")}'ye git` },
  { keys: ["?"], label: "Kısayolları göster" },
];

/** Palet satırlarındaki ipucu: sayfa → "G T" gibi. */
export function goShortcutHint(href: string): string | null {
  const entry = Object.entries(goShortcutKeys).find(([key, target]) => target === href && key !== "ı");
  return entry ? `G ${entry[0].toLocaleUpperCase("tr-TR")}` : null;
}

/**
 * Kısayolun yazmayı bozmayacağı yer mi: odak bir yazı alanında (input, textarea, select) ya da düzenlenebilir içerikte
 * değilse true.
 */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!target || typeof (target as Element).closest !== "function") return false;
  const element = target as HTMLElement;
  if (element.isContentEditable) return true;
  return Boolean(element.closest("input, textarea, select, [contenteditable]:not([contenteditable='false'])"));
}

// Tek tuş kısayolları kapatılabilir (WCAG 2.1.4: ekran okuyucu ya da sesle yazma kullananlar yanlışlıkla tetiklemesin).
// Tercih bu tarayıcıda tutulur (görünüm ayarları gibi); ⌘K / Ctrl+K her zaman çalışır.
export const shortcutsStorageKey = "lumimate:shortcuts";
const shortcutsChangedEvent = "lumimate:shortcuts-changed";

/** Tek tuş kısayolları açık mı (varsayılan açık; depolama okunamazsa da açık). */
export function readShortcutsEnabled(): boolean {
  try {
    return window.localStorage.getItem(shortcutsStorageKey) !== "off";
  } catch {
    return true;
  }
}

export function writeShortcutsEnabled(enabled: boolean) {
  try {
    if (enabled) window.localStorage.removeItem(shortcutsStorageKey);
    else window.localStorage.setItem(shortcutsStorageKey, "off");
  } catch {
    // Depolama kapalıysa tercih saklanamaz; sessizce geç.
  }
  window.dispatchEvent(new Event(shortcutsChangedEvent));
}

export function subscribeShortcutsEnabled(onChange: () => void) {
  const handleStorage = (event: StorageEvent) => {
    if (event.key === shortcutsStorageKey) onChange();
  };
  window.addEventListener("storage", handleStorage);
  window.addEventListener(shortcutsChangedEvent, onChange);
  return () => {
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener(shortcutsChangedEvent, onChange);
  };
}
