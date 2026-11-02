"use client";

import { useId, useSyncExternalStore } from "react";
import { Sheet, Switch } from "@/components/ui/glass";
import { readShortcutsEnabled, shortcutList, subscribeShortcutsEnabled, writeShortcutsEnabled } from "./shortcuts";

const noopSubscribe = () => () => {};

function isApplePlatform() {
  const platform =
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform || navigator.platform || "";
  return /mac|iphone|ipad|ipod/i.test(platform) || /Mac OS X/.test(navigator.userAgent);
}

const getFalse = () => false;
const getTrue = () => true;

/**
 * Klavye kısayolları listesi ("?" ya da komut paletinden). Kısayollar yazı alanında ve panel açıkken çalışmaz. Tek tuş
 * kısayolları buradan kapatılabilir (⌘K / Ctrl+K ve komut paleti açık kalır).
 */
export function ShortcutsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const apple = useSyncExternalStore(noopSubscribe, isApplePlatform, getFalse);
  const enabled = useSyncExternalStore(subscribeShortcutsEnabled, readShortcutsEnabled, getTrue);
  const switchLabelId = useId();
  return (
    <Sheet open={open} onClose={onClose} title="Klavye kısayolları">
      <div className="glass-tint flex min-h-[56px] items-center justify-between gap-[16px] rounded-[16px] px-[14px] py-[8px]">
        <span id={switchLabelId} className="text-lm-body font-medium">
          Tek tuş kısayolları
        </span>
        <Switch checked={enabled} onCheckedChange={writeShortcutsEnabled} aria-labelledby={switchLabelId} />
      </div>
      <dl className="m-0 mt-[8px] flex flex-col">
        {shortcutList.map((item) => (
          <div
            key={item.label}
            className="flex min-h-[44px] items-center justify-between gap-[16px] border-b border-lm-track py-[8px] last:border-b-0"
          >
            <dt className="text-lm-body">{item.label}</dt>
            <dd className="m-0 flex flex-none items-center gap-[6px]">
              {item.keys.map((key, index) => (
                // <kbd> tarayıcıda eş aralıklı yazı alır; uygulamanın yazısı (Inter) kalsın.
                <kbd key={index} className="lm-kbd [font-family:inherit]">
                  {apple && key === "Ctrl" ? "⌘" : key}
                </kbd>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </Sheet>
  );
}
